import { createHmac, timingSafeEqual } from 'node:crypto';
import { PLANS, type PlanId, type PlanStatus } from '../../../src/plans.ts';
import { RequestError } from './pilot.ts';

/** One account's billing record, under its hashed ID. */
export type BillingRecord = {
  /** On a customer's entry (customer/<id>): the account it belongs to. */
  member?: string;
  customerId?: string;
  subscriptionId?: string;
  /** The Stripe subscription's status, as last reported. */
  status?: string;
  periodEnd?: number;
  cancelAtPeriodEnd?: boolean;
  /** The Stripe event time the subscription fields came from, so an older event never overwrites a newer one. */
  eventAt?: number;
  /** Calls that connected this month (Brussels time), by session, so a repeated report counts once. */
  usage?: { month: string; sessions: string[] };
};
export interface BillingStore {
  getWithMetadata(key: string): Promise<{ data: BillingRecord; etag: string } | null>;
  setJSON(
    key: string,
    value: BillingRecord,
    options: { onlyIfMatch: string } | { onlyIfNew: true },
  ): Promise<{ modified: boolean }>;
  delete(key: string): Promise<void>;
}
const recordKey = (member: string) => `member/${member}`;
const customerKey = (customer: string) => `customer/${customer}`;

export const monthKey = (now: number) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Brussels',
    year: 'numeric',
    month: '2-digit',
  }).format(new Date(now));

/** The plan a record gives right now: paid only while Stripe says active or trialing and the period
 *  hasn't run out. A cancelled plan stays paid until its period ends; a failed payment drops to free. */
export function planOf(record: BillingRecord | null, now: number): PlanId {
  if (!record?.status || !['active', 'trialing'].includes(record.status)) return 'free';
  return (record.periodEnd ?? 0) > now ? 'tsuko' : 'free';
}
export function planStatus(record: BillingRecord | null, now: number): PlanStatus {
  const plan = planOf(record, now);
  const used = record?.usage?.month === monthKey(now) ? record.usage.sessions.length : 0;
  const callsPerMonth = PLANS[plan].callsPerMonth;
  return {
    plan,
    callsPerMonth,
    callsLeftThisMonth: Math.max(0, callsPerMonth - used),
    renewsAt: plan === 'tsuko' ? (record?.periodEnd ?? null) : null,
    cancelAtPeriodEnd: plan === 'tsuko' && Boolean(record?.cancelAtPeriodEnd),
    paymentProblem: ['past_due', 'unpaid', 'incomplete'].includes(record?.status ?? ''),
  };
}

async function change(store: BillingStore, key: string, mutate: (r: BillingRecord) => void) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const existing = await store.getWithMetadata(key);
    const record = existing?.data ?? {};
    mutate(record);
    const result = await store.setJSON(
      key,
      record,
      existing ? { onlyIfMatch: existing.etag } : { onlyIfNew: true },
    );
    if (result.modified) return record;
  }
  throw new RequestError(409, 'please_retry');
}
export async function readBilling(store: BillingStore, member: string) {
  return (await store.getWithMetadata(recordKey(member)))?.data ?? null;
}
/** Refuses a new call once this month's allowance is used. */
export async function assertAllowance(store: BillingStore, member: string, now: number) {
  if (planStatus(await readBilling(store, member), now).callsLeftThisMonth <= 0)
    throw new RequestError(429, 'monthly_allowance_used');
}
/** Counts a call that connected toward this month's allowance, once per session. */
export function countCall(store: BillingStore, member: string, sessionId: string, now: number) {
  return change(store, recordKey(member), record => {
    const month = monthKey(now);
    if (record.usage?.month !== month) record.usage = { month, sessions: [] };
    if (!record.usage.sessions.includes(sessionId)) record.usage.sessions.push(sessionId);
  });
}
export async function rememberCustomer(store: BillingStore, member: string, customerId: string) {
  await change(store, recordKey(member), record => {
    record.customerId = customerId;
  });
  await change(store, customerKey(customerId), record => {
    record.member = member;
  });
}

type Subscription = {
  id: string;
  customer: string;
  status: string;
  cancel_at_period_end?: boolean;
  current_period_end?: number;
  items?: { data?: { current_period_end?: number }[] };
  metadata?: Record<string, string>;
};
type StripeEvent = {
  id: string;
  type: string;
  created: number;
  data: { object: Record<string, unknown> };
};

/** Checks Stripe's signature over the raw body (Stripe-Signature: t=…,v1=…), within five minutes. */
export function verifyStripeEvent(
  payload: string,
  header: string | null,
  secret: string,
  now: number,
): StripeEvent {
  if (!header || !secret) throw new RequestError(400, 'invalid_signature');
  const parts = header.split(',').map(part => part.split('='));
  const t = Number(parts.find(([k]) => k === 't')?.[1]);
  const signatures = parts.filter(([k]) => k === 'v1').map(([, v]) => v ?? '');
  if (!Number.isFinite(t) || Math.abs(now / 1000 - t) > 300 || !signatures.length)
    throw new RequestError(400, 'invalid_signature');
  const expected = Buffer.from(
    createHmac('sha256', secret).update(`${t}.${payload}`).digest('hex'),
  );
  if (
    !signatures.some(s => s.length === expected.length && timingSafeEqual(Buffer.from(s), expected))
  )
    throw new RequestError(400, 'invalid_signature');
  return JSON.parse(payload) as StripeEvent;
}

/** Records what a verified Stripe event says about an account's subscription. */
export async function applyStripeEvent(store: BillingStore, event: StripeEvent) {
  const object = event.data.object;
  if (event.type === 'checkout.session.completed') {
    const member = object.client_reference_id;
    if (typeof member === 'string' && typeof object.customer === 'string')
      await rememberCustomer(store, member, object.customer);
    return;
  }
  if (!event.type.startsWith('customer.subscription.')) return;
  const sub = object as unknown as Subscription;
  const member =
    sub.metadata?.member ?? (await store.getWithMetadata(customerKey(sub.customer)))?.data.member;
  if (!member) return;
  await change(store, recordKey(member), record => {
    if ((record.eventAt ?? 0) > event.created) return;
    record.eventAt = event.created;
    record.customerId = sub.customer;
    record.subscriptionId = sub.id;
    record.status = event.type === 'customer.subscription.deleted' ? 'canceled' : sub.status;
    const end = sub.current_period_end ?? sub.items?.data?.[0]?.current_period_end;
    record.periodEnd = end ? end * 1000 : record.periodEnd;
    record.cancelAtPeriodEnd = Boolean(sub.cancel_at_period_end);
  });
}
export async function deleteBilling(store: BillingStore, member: string) {
  const record = await readBilling(store, member);
  if (record?.customerId) await store.delete(customerKey(record.customerId));
  await store.delete(recordKey(member));
}

/** A call to Stripe's API, form-encoded, with the secret key from Netlify. */
export async function stripe(
  path: string,
  params: Record<string, string>,
  key: string,
): Promise<Record<string, unknown>> {
  const response = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams(params),
    signal: AbortSignal.timeout(10_000),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) throw new RequestError(502, 'billing_unavailable');
  return body;
}
