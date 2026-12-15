import type { Config, Context } from '@netlify/functions';
import { assertAccount, assertSameOrigin, RequestError } from './_shared/pilot.ts';
import { readBilling, stripe } from './_shared/billing.ts';
import { billingConfiguration, billingStore, errorResponse, json } from './_shared/platform.ts';
import { verifiedUser } from './_shared/identity.ts';

// Opens Stripe's own page where a subscriber changes their card, switches monthly/yearly or cancels.
export default async (request: Request, context: Context) => {
  try {
    if (request.method !== 'POST') throw new RequestError(405, 'method_not_allowed');
    assertSameOrigin(request);
    const billing = billingConfiguration();
    if (!billing.enabled) throw new RequestError(503, 'billing_unavailable');
    const member = assertAccount(await verifiedUser(context));
    const record = await readBilling(billingStore(context), member);
    if (!record?.customerId) throw new RequestError(404, 'no_subscription');
    const portal = await stripe(
      'billing_portal/sessions',
      { customer: record.customerId, return_url: `${new URL(request.url).origin}/` },
      billing.secretKey,
    );
    if (typeof portal.url !== 'string') throw new RequestError(502, 'billing_unavailable');
    return json({ url: portal.url });
  } catch (error) {
    return errorResponse(error);
  }
};
export const config: Config = { path: '/api/billing-portal' };
