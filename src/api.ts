import { authHeaders, refreshSession } from './auth';
import { HOLD_SECONDS, PILOT_LIMITS, spell } from './limits';
import { REPORT_DETAIL_LIMIT } from './report-reasons';
import { bundled, siteOrigin } from './native';
import { beforeAbort } from './signals';
import type { PlanStatus } from './plans';

export type ServiceStatus = {
  ready: boolean;
  signedIn: boolean;
  invited: boolean;
  voiceBlockReason?: string | null;
  /** callsLeft: today's calls left for this person, when their calls are limited; otherwise null. */
  availability?: { callsLeft: number | null; blockedReason: string | null } | null;
  authState?:
    'signed_out' | 'verified' | 'unconfirmed' | 'invalid_session' | 'identity_unavailable';
  /** "pilot": invited members with the pilot's limits. "members": every confirmed account, limits per day. */
  access?: 'pilot' | 'members';
  signupOpen?: boolean;
  callsPerPerson?: number | null;
  /** Tsuko's operators (the "admin" Identity role) can read reports. */
  admin?: boolean;
  /** Whether plans and payments are on (Stripe set up in Netlify), and this person's plan. */
  billing?: boolean;
  plan?: PlanStatus | null;
  // Whether calls can show the four marks.
  marks?: boolean;
};
export type Ticket = { sessionId: string; signedUrl: string; maxDurationSeconds: number };
export class ApiError extends Error {
  constructor(
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}
/**
 * What to show when a request fails: the API's own wording, or the caller's fallback when no
 * answer came (no network, a timeout), whose browser messages are written for developers.
 */
export const failureMessage = (error: unknown, fallback: string) =>
  error instanceof ApiError ? error.message : fallback;

export const messages: Record<string, string> = {
  sign_in_required: 'Please sign in first.',
  identity_unavailable: 'Your sign-in could not be verified right now. Please try again shortly.',
  invitation_required: 'Your account has not been invited to this pilot yet.',
  daily_limit: 'Today’s pilot calls have all been used. Please come back tomorrow.',
  pilot_busy: `Another session is reserved. Please try again in about ${spell(HOLD_SECONDS / 60)} minutes.`,
  pilot_full: `All ${spell(PILOT_LIMITS.places)} places in this pilot are taken.`,
  pilot_closed: 'This pilot has ended. Thank you for being part of it.',
  daily_allowance_used: 'You’ve had today’s conversations. Come back tomorrow for more.',
  service_daily_limit: 'Tsuko has had all its conversations for today. Please come back tomorrow.',
  service_busy: 'Tsuko is in other conversations right now. Please try again in a few minutes.',
  service_closed:
    'Voice conversations are closed for now. Your account and saved conversations are still here.',
  pilot_configuration_required:
    'Voice is temporarily unavailable while your organiser updates the pilot access settings. Your account and saved conversations are still available.',
  pilot_preparing: 'Voice is being prepared. You can explore the interface now.',
  voice_unavailable:
    'Voice couldn’t connect, so nothing was counted. Please try again in a moment.',
  voice_key_rejected:
    'ElevenLabs rejected the API key. Ask your organiser to check the key saved in Netlify.',
  voice_authentication_failed:
    'Tsuko’s voice service could not authorise the connection. Your organiser needs the private connection-check result to investigate.',
  voice_access_denied:
    'The voice provider denied access. Please share the connection-check result with your organiser.',
  voice_permission_denied:
    'Tsuko’s voice connection is blocked by an API-key permission. Open Check voice connection for the exact requirement and the organiser’s next step.',
  voice_agent_not_found:
    'ElevenLabs could not find the configured agent or version. Your organiser needs to check the agent settings.',
  voice_configuration_rejected:
    'ElevenLabs rejected the agent configuration. Your organiser needs to check the configured agent and version.',
  voice_provider_limit:
    'ElevenLabs has reached a usage or concurrency limit. Please check with your organiser before retrying.',
  voice_credits_required: 'ElevenLabs needs available credits before voice can start.',
  voice_storage_unavailable:
    'Tsuko’s session storage is unavailable. Your organiser needs to check the Netlify setup.',
  please_retry: 'Tsuko is busy right now. Please try again shortly.',
  session_not_found: 'This session can no longer take feedback or reports.',
  invalid_report: `The report couldn’t be sent. Choose what went wrong and keep the note under ${REPORT_DETAIL_LIMIT} characters.`,
  admin_required: 'Only Tsuko’s operators can see reports.',
  account_delete_failed:
    'Your saved conversations were deleted, but the account itself couldn’t be removed just now. Please try again in a moment.',
  history_not_found: 'This conversation is unavailable or has been deleted.',
  history_window_closed: 'This conversation can no longer be updated.',
  invalid_history: 'The conversation could not be saved. Please keep a local copy if needed.',
  invalid_note: 'Your note couldn’t be saved. Keep it within the field limits and try again.',
  monthly_allowance_used:
    'You’ve had this month’s conversations. Upgrade for more, or come back next month.',
  billing_unavailable:
    'Payments are unavailable right now. Nothing was charged. Please try again later.',
  no_subscription: 'There’s no subscription on this account yet.',
  invalid_idea: 'Your idea couldn’t be saved. Keep each field within its limit and try again.',
  idea_not_found: 'This idea is unavailable or has been deleted.',
  idea_conflict: 'This idea was edited in another window. Reload it before editing again.',
  ideas_full: 'You’re tracking as many ideas as Tsuko keeps. Delete one to add another.',
  note_conflict:
    'This note was edited in another window. Download your draft, then reload the saved note before editing again.',
};
export async function api<T>(
  path: string,
  body?: unknown,
  signal?: AbortSignal,
  method?: 'DELETE' | 'PATCH',
): Promise<T> {
  // One deadline covers the whole request, renewing the sign-in included.
  const deadline = signal ?? AbortSignal.timeout(15_000);
  // Renew an expiring session before any protected request, including after
  // Safari suspends background refresh timers. The SDK is a no-op when fresh.
  await beforeAbort(renewSession(), deadline);
  // The bundled iOS app calls the site's API across origins with a bearer token; the website sends its cookie.
  const response = await fetch(`${bundled ? siteOrigin : ''}/api/${path}`, {
    method: method ?? (body === undefined ? 'GET' : 'POST'),
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(await beforeAbort(authHeaders(), deadline)),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: bundled ? 'omit' : 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    signal: deadline,
  });
  // A gateway error can arrive as an HTML page; it fails like any other request.
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload === null)
    throw new ApiError(
      messages[payload?.error] ?? 'That request couldn’t be completed. Please try again later.',
      payload?.error,
    );
  return payload as T;
}

let renewal: Promise<unknown> | null = null;
async function renewSession() {
  if (typeof window === 'undefined') return;
  renewal ??= refreshSession()
    .catch(() => null)
    .finally(() => {
      renewal = null;
    });
  await renewal;
}
