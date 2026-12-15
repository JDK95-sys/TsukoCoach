import { getStore, getDeployStore } from '@netlify/blobs';
import type { Context } from '@netlify/functions';
import {
  RequestError,
  refereeAgent,
  type Access,
  type AtomicStore,
  type ServiceState,
} from './pilot.ts';
import type { IdeaShelf, IdeaStore } from './ideas.ts';
import type { BillingRecord, BillingStore } from './billing.ts';

/** Plans and payments, when the operator has set Stripe up in Netlify. Without these, nothing changes:
 *  calls follow TSUKO_ACCESS alone and no plan is shown. */
export function billingConfiguration() {
  const secretKey = Netlify.env.get('STRIPE_SECRET_KEY') ?? '';
  const monthly = Netlify.env.get('STRIPE_PRICE_MONTHLY') ?? '';
  const yearly = Netlify.env.get('STRIPE_PRICE_YEARLY') ?? '';
  return {
    enabled: Boolean(secretKey && monthly && yearly),
    secretKey,
    webhookSecret: Netlify.env.get('STRIPE_WEBHOOK_SECRET') ?? '',
    prices: { month: monthly, year: yearly },
  };
}
export function billingStore(context: Context): BillingStore {
  const store =
    context.deploy.context === 'production'
      ? getStore({ name: 'tsuko-billing', consistency: 'strong', region: 'eu-central-1' })
      : getDeployStore({
          name: 'tsuko-billing-preview',
          consistency: 'strong',
          region: 'eu-central-1',
        });
  return {
    getWithMetadata: async key => {
      const result = await store.getWithMetadata(key, { type: 'json' });
      if (!result) return null;
      if (!result.etag) throw new RequestError(503, 'unavailable');
      const data: BillingRecord = result.data;
      return { data, etag: result.etag };
    },
    setJSON: (key, value, options) => store.setJSON(key, value, options),
    delete: key => store.delete(key),
  };
}

/** Each account's idea tracker, one entry per account. Kept apart from the calls' shared state, so
 *  editing an idea never contends with a call starting. Preview/local data never shares production's. */
export function ideaStore(context: Context): IdeaStore {
  const store =
    context.deploy.context === 'production'
      ? getStore({ name: 'tsuko-ideas', consistency: 'strong', region: 'eu-central-1' })
      : getDeployStore({
          name: 'tsuko-ideas-preview',
          consistency: 'strong',
          region: 'eu-central-1',
        });
  return {
    getWithMetadata: async key => {
      const result = await store.getWithMetadata(key, { type: 'json' });
      if (!result) return null;
      if (!result.etag) throw new RequestError(503, 'unavailable');
      const data: IdeaShelf = result.data;
      return { data, etag: result.etag };
    },
    setJSON: (key, value, options) => store.setJSON(key, value, options),
    delete: key => store.delete(key),
  };
}

export function sessionStore(context: Context): AtomicStore {
  // Strong reads plus conditional writes protect counters across concurrent invocations.
  // Preview/local data never shares the production store.
  const store =
    context.deploy.context === 'production'
      ? getStore({ name: 'tsuko-pilot', consistency: 'strong', region: 'eu-central-1' })
      : getDeployStore({
          name: 'tsuko-pilot-preview',
          consistency: 'strong',
          region: 'eu-central-1',
        });
  return {
    getWithMetadata: async key => {
      const result = await store.getWithMetadata(key, { type: 'json' });
      if (!result) return null;
      if (!result.etag) throw new RequestError(503, 'unavailable');
      const data: ServiceState = result.data;
      return { data, etag: result.etag };
    },
    setJSON: (key, value, options) => store.setJSON(key, value, options),
  };
}
// A positive whole number from the environment, or the default when it's unset or malformed.
const limit = <T>(name: string, fallback: T) => {
  const value = Number(Netlify.env.get(name));
  return Number.isInteger(value) && value > 0 ? value : fallback;
};
export function configuration() {
  const access: Access =
    Netlify.env.get('TSUKO_ACCESS')?.trim() === 'members'
      ? {
          mode: 'members',
          // No limit per person unless the operator sets one.
          perPerson: limit('TSUKO_CALLS_PER_PERSON', null),
          perDay: limit('TSUKO_CALLS_PER_DAY', 20),
          atOnce: limit('TSUKO_CALLS_AT_ONCE', 2),
        }
      : { mode: 'pilot' };
  return {
    access,
    enabled: Netlify.env.get('TSUKO_VOICE_ENABLED') === 'true',
    apiKey: Netlify.env.get('ELEVENLABS_API_KEY') ?? '',
    agentId: Netlify.env.get('ELEVENLABS_AGENT_ID') ?? '',
    branchId: Netlify.env.get('ELEVENLABS_BRANCH_ID'),
    versionId: Netlify.env.get('ELEVENLABS_VERSION_ID'),
    refereeAgentId: refereeAgent(Netlify.env.get('ELEVENLABS_REFEREE_AGENT_ID')),
    closesAt: Date.parse(Netlify.env.get('TSUKO_PILOT_ENDS_AT') ?? ''),
  };
}
export function json(value: unknown, status = 200) {
  return Response.json(value, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      Pragma: 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex, nofollow',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    },
  });
}
export function errorResponse(error: unknown) {
  return error instanceof RequestError
    ? json({ error: error.code }, error.status)
    : json({ error: 'unavailable' }, 503);
}
