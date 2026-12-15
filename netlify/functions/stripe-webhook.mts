import type { Config, Context } from '@netlify/functions';
import { RequestError } from './_shared/pilot.ts';
import { applyStripeEvent, verifyStripeEvent } from './_shared/billing.ts';
import { billingConfiguration, billingStore, errorResponse, json } from './_shared/platform.ts';

// Stripe's payment events. Nothing is read or written until Stripe's signature over the raw body checks
// out with STRIPE_WEBHOOK_SECRET. Events set absolute subscription state, so a repeat is harmless.
export default async (request: Request, context: Context) => {
  try {
    if (request.method !== 'POST') throw new RequestError(405, 'method_not_allowed');
    const payload = await request.text();
    if (payload.length > 512_000) throw new RequestError(413, 'body_too_large');
    const event = verifyStripeEvent(
      payload,
      request.headers.get('stripe-signature'),
      billingConfiguration().webhookSecret,
      Date.now(),
    );
    await applyStripeEvent(billingStore(context), event);
    return json({ received: true });
  } catch (error) {
    return errorResponse(error);
  }
};
export const config: Config = { path: '/api/stripe-webhook' };
