import { getSettings } from '@netlify/identity';
import type { Config, Context } from '@netlify/functions';
import { credentials, withAppCors } from './_shared/app-origin.ts';
import {
  assertMember,
  assertSameOrigin,
  isReviewer,
  issueVoiceToken,
  parseConsent,
  RequestError,
  readBody,
  updateCall,
} from './_shared/pilot.ts';
import {
  billingConfiguration,
  billingStore,
  configuration,
  errorResponse,
  json,
  sessionStore,
} from './_shared/platform.ts';
import { assertAllowance, countCall } from './_shared/billing.ts';
import { verifiedUser } from './_shared/identity.ts';

// POST issues a call's credential and holds its place, recording the consent the app names. PATCH
// reports that the call connected, which counts it, or that it was abandoned before it did.
export default withAppCors(async (request: Request, context: Context) => {
  try {
    if (request.method !== 'POST' && request.method !== 'PATCH')
      throw new RequestError(405, 'method_not_allowed');
    assertSameOrigin(request);
    const body = await readBody(request);
    const consentVersion = request.method === 'POST' ? parseConsent(body) : undefined;
    const user = await verifiedUser(credentials(request, context));
    const cfg = configuration();
    const member = assertMember(user, cfg.access);
    if (request.method === 'PATCH') {
      await updateCall(sessionStore(context), member, body, Date.now(), cfg.access);
      // With plans on, a call that connected counts toward the person's month.
      if (body.status === 'started' && billingConfiguration().enabled && !isReviewer(user))
        await countCall(billingStore(context), member, String(body.sessionId), Date.now());
      return json({ saved: true });
    }
    const pilot = cfg.access.mode === 'pilot';
    if (!cfg.enabled || !cfg.apiKey || !cfg.agentId || (pilot && !Number.isFinite(cfg.closesAt)))
      throw new RequestError(503, 'pilot_preparing');
    // The pilot is invitation-only; in members mode open registration is the operator's choice.
    if (pilot && !(await getSettings()).disableSignup)
      throw new RequestError(503, 'pilot_configuration_required');
    // With plans on, a month's allowance is checked before any credential is issued.
    if (billingConfiguration().enabled && !isReviewer(user))
      await assertAllowance(billingStore(context), member, Date.now());
    return json(
      await issueVoiceToken({
        ...cfg,
        store: sessionStore(context),
        member,
        now: Date.now(),
        reviewer: isReviewer(user),
        consentVersion,
      }),
    );
  } catch (error) {
    return errorResponse(error);
  }
});
export const config: Config = { path: '/api/session' };
