import type { Config, Context } from '@netlify/functions';
import { assertAccount, assertSameOrigin, RequestError, readBody } from './_shared/pilot.ts';
import { readBilling, stripe } from './_shared/billing.ts';
import { billingConfiguration, billingStore, errorResponse, json } from './_shared/platform.ts';
import { verifiedUser } from './_shared/identity.ts';

// Starts Stripe Checkout for the Tsuko plan, monthly or yearly, for the signed-in account. Website only:
// the iOS app doesn't sell subscriptions (Apple's rules), so this has no app CORS.
export default async (request: Request, context: Context) => {
  try {
    if (request.method !== 'POST') throw new RequestError(405, 'method_not_allowed');
    assertSameOrigin(request);
    const body = await readBody(request, 256);
    if (
      Object.keys(body).join(',') !== 'interval' ||
      !['month', 'year'].includes(String(body.interval))
    )
      throw new RequestError(400, 'invalid_request');
    const billing = billingConfiguration();
    if (!billing.enabled) throw new RequestError(503, 'billing_unavailable');
    const user = await verifiedUser(context);
    const member = assertAccount(user);
    const record = await readBilling(billingStore(context), member);
    const origin = new URL(request.url).origin;
    const session = await stripe(
      'checkout/sessions',
      {
        mode: 'subscription',
        'line_items[0][price]': billing.prices[body.interval as 'month' | 'year'],
        'line_items[0][quantity]': '1',
        client_reference_id: member,
        'subscription_data[metadata][member]': member,
        'automatic_tax[enabled]': 'true',
        allow_promotion_codes: 'true',
        success_url: `${origin}/?billing=success`,
        cancel_url: `${origin}/?billing=cancelled`,
        ...(record?.customerId
          ? { customer: record.customerId, 'customer_update[address]': 'auto' }
          : user?.email
            ? { customer_email: user.email }
            : {}),
      },
      billing.secretKey,
    );
    if (typeof session.url !== 'string') throw new RequestError(502, 'billing_unavailable');
    return json({ url: session.url });
  } catch (error) {
    return errorResponse(error);
  }
};
export const config: Config = { path: '/api/checkout' };
