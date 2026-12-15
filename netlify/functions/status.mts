import { getSettings } from '@netlify/identity';
import type { Config, Context } from '@netlify/functions';
import { credentials, withAppCors } from './_shared/app-origin.ts';
import {
  billingConfiguration,
  billingStore,
  configuration,
  json,
  sessionStore,
} from './_shared/platform.ts';
import { planStatus, readBilling } from './_shared/billing.ts';
import type { PlanStatus } from '../../src/plans.ts';
import { readIdentity } from './_shared/identity.ts';
import { isAdmin, isReviewer, memberKey, callAvailability } from './_shared/pilot.ts';

export default withAppCors(async (request: Request, context: Context) => {
  if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
  const settings = configuration();
  let identityReady = false,
    inviteOnly = false;
  try {
    const identitySettings = await getSettings();
    identityReady = true;
    inviteOnly = identitySettings.disableSignup === true;
  } catch {
    /* Report configuration separately from the user's session. */
  }
  const identity = await readIdentity(credentials(request, context));
  const { access } = settings,
    pilot = access.mode === 'pilot';
  // Registration policy gates new voice calls, never an existing account or history. The pilot is
  // invitation-only; in members mode open registration is the operator's choice, and the end date optional.
  const voiceBlockReason = !identityReady
    ? 'identity_unavailable'
    : pilot && !inviteOnly
      ? 'pilot_configuration_required'
      : pilot && !(Date.now() < settings.closesAt)
        ? 'pilot_closed'
        : !pilot && Date.now() >= settings.closesAt
          ? 'service_closed'
          : !settings.enabled || !settings.apiKey || !settings.agentId
            ? 'pilot_preparing'
            : null;
  const user = identity.user;
  let availability = null;
  const member = Boolean(
    user?.confirmedAt && (!pilot || user.roles?.includes('pilot') || isReviewer(user)),
  );
  if (user && member) {
    try {
      const state = await sessionStore(context).getWithMetadata('pilot-v1', { type: 'json' });
      availability = callAvailability(
        state?.data ?? null,
        memberKey(user.id),
        Date.now(),
        settings.closesAt,
        isReviewer(user),
        access,
      );
    } catch {
      /* The authoritative session endpoint still checks storage before issuing a credential. */
    }
  }
  // With plans on: the person's plan and calls left this month. A used-up month blocks new calls.
  const billingOn = billingConfiguration().enabled;
  let plan: PlanStatus | null = null;
  if (billingOn && user?.confirmedAt) {
    try {
      plan = planStatus(await readBilling(billingStore(context), memberKey(user.id)), Date.now());
      if (
        availability &&
        !availability.blockedReason &&
        !isReviewer(user) &&
        plan.callsLeftThisMonth <= 0
      )
        availability = { ...availability, blockedReason: 'monthly_allowance_used' as never };
    } catch {
      /* The session endpoint checks the allowance itself. */
    }
  }
  return json({
    billing: billingOn,
    plan,
    ready: voiceBlockReason === null,
    voiceBlockReason,
    authState: identity.state,
    signedIn: Boolean(user?.confirmedAt),
    invited: member,
    // Operators see Reports under Your access.
    admin: Boolean(user?.confirmedAt) && isAdmin(user),
    access: access.mode,
    // Whether the app offers "Create an account": members mode with Identity registration open.
    signupOpen: !pilot && identityReady && !inviteOnly,
    // Calls a day for each person, when members mode limits them; null when nothing does.
    callsPerPerson: pilot ? null : access.perPerson,
    availability,
    // Whether calls can show the four marks. A call still runs without them if the referee is unavailable.
    marks: Boolean(settings.refereeAgentId),
  });
});
export const config: Config = { path: '/api/status' };
