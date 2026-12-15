import { createHash, randomUUID } from 'node:crypto';
import { appBearer } from './app-origin.ts';
import { CONSENT_FORMAT } from '../../../src/consent.ts';
import { HISTORY_DAYS, type SavedConversation } from '../../../src/history-types.ts';
import { CALL_SECONDS, HOLD_SECONDS, PILOT_LIMITS, WAIT_SECONDS } from '../../../src/limits.ts';
import {
  REPORT_DETAIL_LIMIT,
  reportReasons,
  type ReportReason,
  type ReportView,
} from '../../../src/report-reasons.ts';

export class RequestError extends Error {
  constructor(
    public status: number,
    public code: string,
  ) {
    super(code);
  }
}
type Session = {
  /** The account's hashed ID (memberKey). Gone once the account is deleted. */
  member?: string;
  createdAt: number;
  /** reserved: while the voice credential is requested. issued: the app has it, and the call holds its
   *  place until it connects or WAIT runs out. started: the call connected, and counts. cancelled: it was
   *  abandoned before it connected. failed: no credential was returned. */
  status: 'reserved' | 'issued' | 'started' | 'cancelled' | 'failed';
  /** When the call connected. */
  startedAt?: number;
  /** The consent step the person accepted for this call (CONSENT_VERSION), and when. Calls from builds
   *  that don't send it have neither. */
  consentVersion?: string;
  consentedAt?: number;
  rating?: number;
  wouldReuse?: boolean;
  report?: { reason: ReportReason; detail?: string; at: number };
  conversation?: SavedConversation;
  historyDeleted?: boolean;
  /** App Review's sessions: recorded like any other but outside every limit. */
  outsideLimits?: boolean;
  /** The call's referee URL was issued. Each call gets one. */
  referee?: boolean;
};
/** Who can start a call, and how often (TSUKO_ACCESS). The pilot: invited members with the "pilot" role,
 *  within PILOT_LIMITS, one call at a time, until the pilot's end date.
 *  Members: every confirmed account, with limits per day and at once, an optional limit per person per
 *  day, and an optional end date. Whether people can create accounts themselves is Identity's
 *  registration setting. */
export type Access = { mode: 'pilot' } | MembersAccess;
export type MembersAccess = {
  mode: 'members';
  perPerson: number | null;
  perDay: number;
  atOnce: number;
};
const PILOT: Access = { mode: 'pilot' };
const HOLD = HOLD_SECONDS * 1000;
const WAIT = WAIT_SECONDS * 1000;
/** How many call credentials may be issued for each call a limit allows (see availability). */
export const TICKETS_PER_CALL = 2;
/** Sessions, their feedback, reports and saved conversations are kept this long. */
export const RETENTION_MS = HISTORY_DAYS * 86_400_000;
/** Session IDs are the server's randomUUID()s. */
export const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** Why a call is refused, and the status that answers it. */
const refusals = {
  pilot_closed: 403,
  pilot_full: 403,
  service_closed: 403,
  daily_limit: 429,
  daily_allowance_used: 429,
  service_daily_limit: 429,
  pilot_busy: 409,
  service_busy: 409,
} as const;
type Refusal = keyof typeof refusals;
function refuse(reason: Refusal): never {
  throw new RequestError(refusals[reason], reason);
}
export type ServiceState = {
  /** Calls that connected, per day. */
  daily: Record<string, number>;
  /** The pilot's places: each member who has had a call, and how many calls. */
  members: Record<string, { used: number }>;
  sessions: Record<string, Session>;
};
export interface AtomicStore {
  getWithMetadata(
    key: string,
    options: { type: 'json' },
  ): Promise<{ data: ServiceState; etag: string } | null>;
  setJSON(
    key: string,
    value: ServiceState,
    options: { onlyIfMatch: string } | { onlyIfNew: true },
  ): Promise<{ modified: boolean }>;
}
export const memberKey = (id: string) =>
  createHash('sha256').update(`tsuko-pilot:${id}`).digest('hex');
export const blankState = (): ServiceState => ({ daily: {}, members: {}, sessions: {} });
export const dayKey = (now: number) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Brussels',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(now));

/** Whether a session was given a voice credential: issued, and perhaps connected since. */
export const credentialed = (session: Session) =>
  session.status === 'issued' || session.status === 'started';
/** A call that hasn't connected yet and can still: it holds its place, and one of the day's calls. */
const waiting = (session: Session, now: number) =>
  (session.status === 'reserved' || session.status === 'issued') && session.createdAt + WAIT > now;
const connected = (session: Session, now: number) =>
  session.status === 'started' && (session.startedAt ?? session.createdAt) + HOLD > now;
const closedReason = (now: number, closesAt: number, access: Access): Refusal | null =>
  access.mode === 'pilot'
    ? !Number.isFinite(closesAt) || now >= closesAt
      ? 'pilot_closed'
      : null
    : Number.isFinite(closesAt) && now >= closesAt
      ? 'service_closed'
      : null;

/** Whether this member can start a call now, and how many calls they have left today if their calls are
 *  limited (members mode with a limit per person). */
export function callAvailability(
  current: ServiceState | null,
  member: string,
  now: number,
  closesAt: number,
  reviewer = false,
  access: Access = PILOT,
) {
  if (reviewer) return { callsLeft: null, blockedReason: closedReason(now, closesAt, access) };
  return availability(current ?? blankState(), member, now, closesAt, access);
}

// A call counts once it connects. Until then it holds its place, as one of the calls that can run at
// once and one of the day's calls, so a place isn't promised twice. The member's own waiting call doesn't
// stand in their way: a new start replaces it. The pilot also has its places; members mode can limit
// each person's calls a day.
function availability(
  state: ServiceState,
  member: string,
  now: number,
  closesAt: number,
  access: Access,
): { callsLeft: number | null; blockedReason: Refusal | null } {
  const pilot = access.mode === 'pilot';
  const perDay = pilot ? PILOT_LIMITS.perDay : access.perDay;
  const perPerson = pilot ? null : access.perPerson;
  const today = dayKey(now);
  const others = Object.values(state.sessions).filter(
    session => !session.outsideLimits && !(session.member === member && waiting(session, now)),
  );
  const held = others.filter(session => waiting(session, now) || connected(session, now)).length;
  const calls = state.daily[today] ?? 0;
  // Calls are counted when the app reports them connected, which a modified client can skip. So the
  // credentials issued today are capped too, at TICKETS_PER_CALL times each limit: room for honest
  // retries and abandoned starts, with a hard ceiling on what a client that never reports can use.
  const ticketsToday = Object.values(state.sessions).filter(
    session =>
      !session.outsideLimits && session.status !== 'failed' && dayKey(session.createdAt) === today,
  );
  const dayTicketsUsed = ticketsToday.length >= TICKETS_PER_CALL * perDay;
  const personTicketsUsed =
    perPerson !== null &&
    ticketsToday.filter(session => session.member === member).length >=
      TICKETS_PER_CALL * perPerson;
  const callsLeft =
    perPerson === null
      ? null
      : Math.max(
          0,
          perPerson -
            others.filter(
              session =>
                session.member === member &&
                session.status === 'started' &&
                dayKey(session.startedAt ?? session.createdAt) === today,
            ).length,
        );
  const blockedReason =
    closedReason(now, closesAt, access) ??
    (callsLeft === 0 || personTicketsUsed
      ? 'daily_allowance_used'
      : pilot && !state.members[member] && Object.keys(state.members).length >= PILOT_LIMITS.places
        ? 'pilot_full'
        : calls >= perDay || dayTicketsUsed
          ? pilot
            ? 'daily_limit'
            : 'service_daily_limit'
          : held >= (pilot ? 1 : access.atOnce) ||
              calls + others.filter(session => waiting(session, now)).length >= perDay
            ? pilot
              ? 'pilot_busy'
              : 'service_busy'
            : null);
  return { callsLeft, blockedReason };
}

export function prune(state: ServiceState, now: number, closesAt: number, access: Access = PILOT) {
  const cutoff = now - RETENTION_MS;
  for (const [id, session] of Object.entries(state.sessions))
    if (session.createdAt < cutoff) delete state.sessions[id];
  const cutoffDay = dayKey(cutoff);
  for (const day of Object.keys(state.daily)) if (day < cutoffDay) delete state.daily[day];
  // A pilot keeps its places until RETENTION_MS after it closes. Otherwise a member's record goes with
  // their last session.
  if (access.mode === 'pilot' && closesAt >= cutoff) return;
  const current = new Set(Object.values(state.sessions).map(session => session.member));
  for (const member of Object.keys(state.members))
    if (!current.has(member)) delete state.members[member];
}

export async function transaction<T>(
  store: AtomicStore,
  mutate: (state: ServiceState) => T,
): Promise<T> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const existing = await store.getWithMetadata('pilot-v1', { type: 'json' });
    const next = existing?.data ?? blankState();
    const value = mutate(next);
    const result = await store.setJSON(
      'pilot-v1',
      next,
      existing ? { onlyIfMatch: existing.etag } : { onlyIfNew: true },
    );
    if (result.modified) return value;
  }
  throw new RequestError(409, 'please_retry');
}

/** Holds a place for a call. Nothing is counted until the call connects (updateCall). */
export async function reserve(
  store: AtomicStore,
  member: string,
  now: number,
  closesAt: number,
  reviewer = false,
  access: Access = PILOT,
  consentVersion?: string,
) {
  return transaction(store, state => {
    prune(state, now, closesAt, access);
    const closed = closedReason(now, closesAt, access);
    if (closed) refuse(closed);
    if (!reviewer) {
      const { blockedReason } = availability(state, member, now, closesAt, access);
      if (blockedReason) refuse(blockedReason);
      // A new start replaces a call the member left waiting, in another tab or a closed one.
      for (const session of Object.values(state.sessions))
        if (session.member === member && waiting(session, now)) session.status = 'cancelled';
    }
    const id = randomUUID();
    state.sessions[id] = {
      member,
      createdAt: now,
      status: 'reserved',
      ...(consentVersion ? { consentVersion, consentedAt: now } : {}),
      // Recorded like any session, so history and feedback keep working, but outside every limit.
      ...(reviewer ? { outsideLimits: true } : {}),
    };
    return id;
  });
}

/** A call's request names the consent step the person accepted (CONSENT_VERSION). Builds from before
 *  that send an empty body, and their calls go ahead with the consent unrecorded. */
export function parseConsent(body: Record<string, unknown>) {
  const keys = Object.keys(body).join(',');
  if (!keys) return undefined;
  if (
    keys !== 'consentVersion' ||
    typeof body.consentVersion !== 'string' ||
    !CONSENT_FORMAT.test(body.consentVersion)
  )
    throw new RequestError(400, 'invalid_body');
  return body.consentVersion;
}

export async function markSession(store: AtomicStore, id: string, status: 'issued' | 'failed') {
  await transaction(store, state => {
    if (!state.sessions[id]) throw new RequestError(409, 'please_retry');
    state.sessions[id].status = status;
  });
}

/** The app reports that a call connected, which counts it, or that it was abandoned before it did, which
 *  frees its place. A call that connected counts even if its place had lapsed or a new start replaced it,
 *  and is never uncounted. */
export async function updateCall(
  store: AtomicStore,
  member: string,
  body: Record<string, unknown>,
  now: number,
  access: Access = PILOT,
) {
  if (
    Object.keys(body).sort().join(',') !== 'sessionId,status' ||
    typeof body.sessionId !== 'string' ||
    !SESSION_ID.test(body.sessionId) ||
    (body.status !== 'started' && body.status !== 'cancelled')
  )
    throw new RequestError(400, 'invalid_body');
  const status = body.status;
  await transaction(store, state => {
    const session = state.sessions[body.sessionId as string];
    if (
      !session ||
      session.member !== member ||
      session.status === 'reserved' ||
      session.status === 'failed'
    )
      throw new RequestError(404, 'session_not_found');
    if (status === 'cancelled') {
      if (session.status === 'issued') session.status = 'cancelled';
      return;
    }
    if (session.status === 'started') return;
    session.status = 'started';
    session.startedAt = now;
    if (session.outsideLimits) return;
    const day = dayKey(now);
    state.daily[day] = (state.daily[day] ?? 0) + 1;
    if (access.mode === 'pilot')
      state.members[member] = { used: (state.members[member]?.used ?? 0) + 1 };
  });
}

export async function saveFeedback(
  store: AtomicStore,
  member: string,
  body: Record<string, unknown>,
  now: number,
) {
  if (
    Object.keys(body).sort().join(',') !== 'rating,sessionId,wouldReuse' ||
    typeof body.sessionId !== 'string' ||
    !SESSION_ID.test(body.sessionId) ||
    !Number.isInteger(body.rating) ||
    Number(body.rating) < 1 ||
    Number(body.rating) > 5 ||
    typeof body.wouldReuse !== 'boolean'
  )
    throw new RequestError(400, 'invalid_feedback');
  await transaction(store, state => {
    const session = state.sessions[body.sessionId as string];
    if (
      !session ||
      session.member !== member ||
      !credentialed(session) ||
      now - session.createdAt >= RETENTION_MS
    )
      throw new RequestError(404, 'session_not_found');
    session.rating = body.rating as number;
    session.wouldReuse = body.wouldReuse as boolean;
  });
}

/** A report about one of the member's own conversations. It stays on the session record, next to the
 *  saved text if the member kept it, until the session is pruned after RETENTION_MS. */
export async function saveReport(
  store: AtomicStore,
  member: string,
  body: Record<string, unknown>,
  now: number,
) {
  const keys = Object.keys(body).sort().join(',');
  if (
    (keys !== 'reason,sessionId' && keys !== 'detail,reason,sessionId') ||
    typeof body.sessionId !== 'string' ||
    !SESSION_ID.test(body.sessionId) ||
    !reportReasons.includes(body.reason as ReportReason) ||
    (keys.startsWith('detail') &&
      (typeof body.detail !== 'string' || body.detail.length > REPORT_DETAIL_LIMIT))
  )
    throw new RequestError(400, 'invalid_report');
  const sessionId = body.sessionId,
    reason = body.reason as ReportReason;
  const detail = typeof body.detail === 'string' ? body.detail.trim() : '';
  await transaction(store, state => {
    const session = state.sessions[sessionId];
    if (
      !session ||
      session.member !== member ||
      !credentialed(session) ||
      now - session.createdAt >= RETENTION_MS
    )
      throw new RequestError(404, 'session_not_found');
    session.report = { reason, ...(detail ? { detail } : {}), at: now };
  });
  return { sessionId, reason };
}

/** Tsuko's operators: the "admin" Identity role, which the operator assigns. Admins can read reports. */
export const isAdmin = (user: { roles?: string[] } | null) =>
  Boolean(user?.roles?.includes('admin'));
/** Every report still on record, newest first, with the conversation's text when the person saved it and
 *  hasn't deleted it. Reports go when their session does, RETENTION_MS after it started. */
export function listReports(state: ServiceState | null, now: number): ReportView[] {
  return Object.entries(state?.sessions ?? {})
    .filter(([, session]) => session.report && now < session.createdAt + RETENTION_MS)
    .map(([sessionId, session]) => ({
      sessionId,
      reason: session.report!.reason,
      ...(session.report!.detail ? { detail: session.report!.detail } : {}),
      reportedAt: session.report!.at,
      startedAt: session.createdAt,
      conversation:
        session.conversation && !session.historyDeleted
          ? session.conversation.lines.map(({ role, message }) => ({ role, message }))
          : null,
    }))
    .sort((a, b) => b.reportedAt - a.reportedAt);
}

/** Claims the one referee a call may have: only for the member's own issued session, within the
 * quarter hour a signed URL lasts. The referee itself is optional, so callers treat any refusal as no marks. */
export async function claimReferee(
  store: AtomicStore,
  member: string,
  body: Record<string, unknown>,
  now: number,
) {
  if (
    Object.keys(body).join(',') !== 'sessionId' ||
    typeof body.sessionId !== 'string' ||
    !SESSION_ID.test(body.sessionId)
  )
    throw new RequestError(400, 'invalid_body');
  await transaction(store, state => {
    const session = state.sessions[body.sessionId as string];
    if (
      !session ||
      session.member !== member ||
      !credentialed(session) ||
      now - session.createdAt >= 900_000
    )
      throw new RequestError(404, 'session_not_found');
    if (session.referee) throw new RequestError(409, 'referee_used');
    session.referee = true;
  });
}

export function assertAccount(user: { id: string; confirmedAt?: string } | null) {
  // Require the live Identity /user response. JWT fallback data has no confirmedAt.
  if (!user?.id || !user.confirmedAt) throw new RequestError(401, 'sign_in_required');
  return memberKey(user.id);
}
/** App Review's account: the "reviewer" Identity role. It is never blocked by the pilot's limits, and its
 *  calls don't take the pilot's daily or one-at-a-time capacity. The operator assigns it in Netlify Identity. */
export const isReviewer = (user: { roles?: string[] } | null) =>
  Boolean(user?.roles?.includes('reviewer'));
export function assertMember(
  user: { id: string; confirmedAt?: string; roles?: string[] } | null,
  access: Access = PILOT,
) {
  const member = assertAccount(user);
  // In members mode every confirmed account takes part; the pilot needs the role.
  if (access.mode === 'pilot' && !user?.roles?.includes('pilot') && !isReviewer(user))
    throw new RequestError(403, 'invitation_required');
  return member;
}

export function assertSameOrigin(request: Request) {
  const origin = request.headers.get('origin');
  if (origin && origin === new URL(request.url).origin) return;
  // The iOS app signs requests with a bearer token rather than a cookie; see app-origin.ts.
  if (appBearer(request)) return;
  throw new RequestError(403, 'origin_rejected');
}

export async function readBody(
  request: Request,
  maxBytes = 2048,
): Promise<Record<string, unknown>> {
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json')
    throw new RequestError(415, 'json_required');
  if (Number(request.headers.get('content-length')) > maxBytes)
    throw new RequestError(413, 'body_too_large');
  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (reader) {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.length;
      if (size > maxBytes) {
        await reader.cancel();
        throw new RequestError(413, 'body_too_large');
      }
      chunks.push(part.value);
    }
  }
  let body: unknown;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new RequestError(400, 'invalid_json');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body))
    throw new RequestError(400, 'invalid_body');
  return body as Record<string, unknown>;
}

// The text-only agent that scores the four marks during a call. Set ELEVENLABS_REFEREE_AGENT_ID to
// your own referee agent to turn the marks on; left empty or set to "off", calls run without marks.
export const refereeAgent = (value: string | undefined) => {
  const id = value?.trim() ?? '';
  return id === 'off' ? '' : id;
};

/** ElevenLabs' endpoint that signs a conversation URL for one agent, with any extra parameters. */
export function signedUrlEndpoint(
  agentId: string,
  params: Record<string, string | undefined> = {},
) {
  const url = new URL('https://api.elevenlabs.io/v1/convai/conversation/get-signed-url');
  url.searchParams.set('agent_id', agentId);
  for (const [name, value] of Object.entries(params)) if (value) url.searchParams.set(name, value);
  return url;
}
/** A request to ElevenLabs with the server's key: never redirected, never cached, with a deadline. */
export const askProvider = (url: URL, apiKey: string, ms: number, fetcher: typeof fetch = fetch) =>
  fetcher(url, {
    headers: { 'xi-api-key': apiKey.trim() },
    signal: AbortSignal.timeout(ms),
    redirect: 'error',
    cache: 'no-store',
  });
/** A signed URL is accepted only for the expected agent on ElevenLabs' own conversation endpoint. */
export function isConversationUrl(value: unknown, agentId: string): value is string {
  if (typeof value !== 'string' || value.length > 20_000) return false;
  try {
    const signed = new URL(value);
    return (
      signed.protocol === 'wss:' &&
      signed.hostname === 'api.elevenlabs.io' &&
      !signed.port &&
      !signed.username &&
      !signed.password &&
      signed.pathname === '/v1/convai/conversation' &&
      signed.searchParams.get('agent_id') === agentId &&
      Boolean(signed.searchParams.get('conversation_signature'))
    );
  } catch {
    return false;
  }
}

/** A signed URL for the text-only referee that lights the four marks during a call. It is optional:
 * any failure returns nothing and the call goes ahead without marks, so this never throws. */
export async function issueRefereeUrl(options: {
  apiKey: string;
  agentId: string;
  fetcher?: typeof fetch;
}) {
  try {
    const url = signedUrlEndpoint(options.agentId, { include_conversation_id: 'true' });
    const result = await askProvider(url, options.apiKey, 4000, options.fetcher);
    if (!result.ok) return undefined;
    const body = (await result.json()) as { signed_url?: unknown };
    return isConversationUrl(body.signed_url, options.agentId) ? body.signed_url : undefined;
  } catch {
    return undefined;
  }
}

export async function issueVoiceToken(options: {
  store: AtomicStore;
  member: string;
  now: number;
  closesAt: number;
  reviewer?: boolean;
  access?: Access;
  consentVersion?: string;
  apiKey: string;
  agentId: string;
  branchId?: string;
  versionId?: string;
  fetcher?: typeof fetch;
}) {
  let sessionId: string;
  try {
    sessionId = await reserve(
      options.store,
      options.member,
      options.now,
      options.closesAt,
      options.reviewer,
      options.access,
      options.consentVersion,
    );
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError(503, 'voice_storage_unavailable');
  }
  try {
    const url = signedUrlEndpoint(options.agentId, {
      // Single-use signature: the embedded UI cannot reuse a credential to bypass quotas.
      include_conversation_id: 'true',
      branch_id: options.branchId,
      version_id: options.versionId,
    });
    const result = await askProvider(url, options.apiKey, 8000, options.fetcher);
    if (!result.ok) {
      throw new RequestError(503, await providerFailureCode(result));
    }
    const body = (await result.json()) as { signed_url?: unknown };
    if (!isConversationUrl(body.signed_url, options.agentId)) throw new Error('invalid_url');
    await markSession(options.store, sessionId, 'issued');
    return { sessionId, signedUrl: body.signed_url, maxDurationSeconds: CALL_SECONDS };
  } catch (error) {
    await markSession(options.store, sessionId, 'failed').catch(() => undefined);
    if (error instanceof RequestError) throw error;
    throw new RequestError(503, 'voice_unavailable');
  }
}

async function providerFailureCode(response: Response): Promise<string> {
  return (await providerFailureDetails(response)).category;
}

export async function providerFailureDetails(response: Response): Promise<{
  category: string;
  providerCode: string;
  requiredPermission?: 'convai_read' | 'convai_write';
}> {
  // HTTP 401 alone is not proof of an invalid key. Only return known categories;
  // provider messages, headers, credentials and response bodies never leave here.
  let code: unknown;
  let message: unknown;
  try {
    const body = await response.json();
    code = body?.detail?.status ?? body?.detail?.code ?? body?.error?.code ?? body?.code;
    message = body?.detail?.message ?? body?.error?.message;
  } catch {
    /* Non-JSON upstream errors use the HTTP fallback. */
  }
  const known: Record<string, string> = {
    invalid_api_key: 'voice_key_rejected',
    api_key_expired: 'voice_key_rejected',
    missing_permissions: 'voice_permission_denied',
    insufficient_permissions: 'voice_permission_denied',
    quota_exceeded: 'voice_credits_required',
    insufficient_credits: 'voice_credits_required',
    agent_not_found: 'voice_agent_not_found',
    too_many_concurrent_requests: 'voice_provider_limit',
    rate_limit_exceeded: 'voice_provider_limit',
  };
  const fallback: Record<number, string> = {
    401: 'voice_authentication_failed',
    402: 'voice_credits_required',
    403: 'voice_access_denied',
    404: 'voice_agent_not_found',
    422: 'voice_configuration_rejected',
    429: 'voice_provider_limit',
  };
  const providerCode =
    typeof code === 'string' && Object.hasOwn(known, code) ? code : 'unknown_provider_error';
  const category = known[providerCode] ?? fallback[response.status] ?? 'voice_unavailable';
  // Only these two fixed permission names can leave the server. Never echo a
  // provider message: it could contain a credential, transcript or account data.
  const permissions =
    category === 'voice_permission_denied' && typeof message === 'string'
      ? [...new Set(message.match(/\bconvai_(?:read|write)\b/g) ?? [])]
      : [];
  const requiredPermission =
    permissions.length === 1 ? (permissions[0] as 'convai_read' | 'convai_write') : undefined;
  return { category, providerCode, ...(requiredPermission ? { requiredPermission } : {}) };
}
