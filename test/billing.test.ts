import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  applyStripeEvent,
  assertAllowance,
  countCall,
  deleteBilling,
  planStatus,
  readBilling,
  verifyStripeEvent,
  type BillingRecord,
  type BillingStore,
} from '../netlify/functions/_shared/billing.ts';

class MemoryStore implements BillingStore {
  items = new Map<string, { data: BillingRecord; etag: number }>();
  async getWithMetadata(key: string) {
    const e = this.items.get(key);
    return e ? { data: structuredClone(e.data), etag: String(e.etag) } : null;
  }
  async setJSON(
    key: string,
    value: BillingRecord,
    o: { onlyIfMatch: string } | { onlyIfNew: true },
  ) {
    const e = this.items.get(key);
    if ('onlyIfNew' in o ? e : String(e?.etag) !== o.onlyIfMatch) return { modified: false };
    this.items.set(key, { data: structuredClone(value), etag: (e?.etag ?? 0) + 1 });
    return { modified: true };
  }
  async delete(key: string) {
    this.items.delete(key);
  }
}
const NOW = Date.UTC(2026, 10, 10, 12);
const DAY = 86_400_000;
const sub = (status: string, extra: object = {}) => ({
  id: 'sub_1',
  customer: 'cus_1',
  status,
  current_period_end: (NOW + 20 * DAY) / 1000,
  metadata: { member: 'm1' },
  ...extra,
});
const event = (type: string, object: object, created = NOW / 1000) => ({
  id: `evt_${type}_${created}`,
  type,
  created,
  data: { object: object as Record<string, unknown> },
});
async function use(store: MemoryStore, n: number) {
  for (let i = 0; i < n; i++) await countCall(store, 'm1', `s${i}`, NOW);
}

test('free plan allows 2 conversations a month', async () => {
  const store = new MemoryStore();
  await use(store, 2);
  assert.equal(planStatus(await readBilling(store, 'm1'), NOW).callsLeftThisMonth, 0);
  await assert.rejects(assertAllowance(store, 'm1', NOW), { code: 'monthly_allowance_used' });
});

test('paid plan allows 30 conversations a month', async () => {
  const store = new MemoryStore();
  await applyStripeEvent(store, event('customer.subscription.created', sub('active')));
  await use(store, 29);
  await assertAllowance(store, 'm1', NOW);
  await use(store, 30);
  await assert.rejects(assertAllowance(store, 'm1', NOW), { code: 'monthly_allowance_used' });
});

test('the same call reported twice counts once, and a new month starts fresh', async () => {
  const store = new MemoryStore();
  await countCall(store, 'm1', 's1', NOW);
  await countCall(store, 'm1', 's1', NOW);
  assert.equal(planStatus(await readBilling(store, 'm1'), NOW).callsLeftThisMonth, 1);
  await use(store, 2);
  assert.equal(planStatus(await readBilling(store, 'm1'), NOW + 25 * DAY).callsLeftThisMonth, 2);
});

test('a cancelled plan stays paid until its period ends, then is free', async () => {
  const store = new MemoryStore();
  await applyStripeEvent(
    store,
    event('customer.subscription.updated', sub('active', { cancel_at_period_end: true })),
  );
  const record = await readBilling(store, 'm1');
  assert.equal(planStatus(record, NOW).plan, 'tsuko');
  assert.equal(planStatus(record, NOW).cancelAtPeriodEnd, true);
  assert.equal(planStatus(record, NOW + 21 * DAY).plan, 'free');
  await applyStripeEvent(
    store,
    event('customer.subscription.deleted', sub('canceled'), NOW / 1000 + 1),
  );
  assert.equal(planStatus(await readBilling(store, 'm1'), NOW).plan, 'free');
});

test('a failed payment drops to free and flags the problem', async () => {
  const store = new MemoryStore();
  await applyStripeEvent(store, event('customer.subscription.updated', sub('past_due')));
  const status = planStatus(await readBilling(store, 'm1'), NOW);
  assert.equal(status.plan, 'free');
  assert.equal(status.paymentProblem, true);
});

test('an older event never overwrites a newer one', async () => {
  const store = new MemoryStore();
  await applyStripeEvent(
    store,
    event('customer.subscription.updated', sub('canceled'), NOW / 1000 + 10),
  );
  await applyStripeEvent(store, event('customer.subscription.updated', sub('active'), NOW / 1000));
  assert.equal(planStatus(await readBilling(store, 'm1'), NOW).plan, 'free');
});

test('checkout links the Stripe customer, so events without metadata still find the account', async () => {
  const store = new MemoryStore();
  await applyStripeEvent(
    store,
    event('checkout.session.completed', { client_reference_id: 'm1', customer: 'cus_1' }),
  );
  await applyStripeEvent(
    store,
    event('customer.subscription.updated', sub('active', { metadata: {} })),
  );
  assert.equal(planStatus(await readBilling(store, 'm1'), NOW).plan, 'tsuko');
  await deleteBilling(store, 'm1');
  assert.equal(store.items.size, 0);
});

const SECRET = 'whsec_test';
const sign = (payload: string, t: number, secret = SECRET) =>
  `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${payload}`).digest('hex')}`;

test('a correctly signed Stripe notice is accepted', () => {
  const payload = JSON.stringify(event('customer.subscription.updated', sub('active')));
  const t = NOW / 1000;
  assert.equal(
    verifyStripeEvent(payload, sign(payload, t), SECRET, NOW).type,
    'customer.subscription.updated',
  );
});

test('forged, tampered, stale or unsigned Stripe notices are refused', () => {
  const payload = JSON.stringify(event('customer.subscription.updated', sub('active')));
  const t = NOW / 1000;
  for (const [body, header, secret] of [
    [payload, sign(payload, t, 'whsec_wrong'), SECRET],
    [payload.replace('active', 'trialing'), sign(payload, t), SECRET],
    [payload, sign(payload, t - 600), SECRET],
    [payload, null, SECRET],
    [payload, sign(payload, t), ''],
  ] as const)
    assert.throws(() => verifyStripeEvent(body, header, secret, NOW), {
      code: 'invalid_signature',
    });
});
