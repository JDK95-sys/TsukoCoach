import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertMember,
  assertSameOrigin,
  blankState,
  claimReferee,
  dayKey,
  isReviewer,
  issueRefereeUrl,
  issueVoiceToken,
  markSession,
  memberKey,
  parseConsent,
  prune,
  refereeAgent,
  readBody,
  reserve,
  saveFeedback,
  saveReport,
  transaction,
  listReports,
  isAdmin,
  callAvailability,
  updateCall,
  type Access,
  type AtomicStore,
  type MembersAccess,
  type ServiceState,
} from '../netlify/functions/_shared/pilot.ts';
import { CONSENT_VERSION } from '../src/consent.ts';
import { PILOT_LIMITS } from '../src/limits.ts';

class MemoryStore implements AtomicStore {
  state: ServiceState | null = null;
  revision = 0;
  async getWithMetadata() {
    return this.state ? { data: structuredClone(this.state), etag: String(this.revision) } : null;
  }
  async setJSON(
    _key: string,
    value: ServiceState,
    condition: { onlyIfMatch: string } | { onlyIfNew: true },
  ) {
    if (
      'onlyIfNew' in condition
        ? Boolean(this.state)
        : condition.onlyIfMatch !== String(this.revision)
    )
      return { modified: false };
    this.state = structuredClone(value);
    this.revision++;
    return { modified: true };
  }
}
const now = Date.UTC(2026, 9, 3, 10);
// How long a connected call holds its place, and how long one that hasn't connected yet does.
const LEASE_GAP = 660_000;
const WAIT_GAP = 420_000;
const end = now + 14 * 86_400_000;
const options = (store = new MemoryStore()) => ({
  store,
  member: 'member-a',
  now,
  closesAt: end,
  apiKey: 'test-secret',
  agentId: 'fixed-agent',
  branchId: 'fixed-branch',
  versionId: 'fixed-version',
  fetcher: (async () =>
    Response.json({
      signed_url:
        'wss://api.elevenlabs.io/v1/convai/conversation?agent_id=fixed-agent&conversation_signature=fake-offline-signature',
    })) as typeof fetch,
});
/** A call that got its credential and connected at `at`. */
async function connect(
  store: MemoryStore,
  member: string,
  at: number,
  closesAt = end,
  access?: Access,
) {
  const sessionId = await reserve(store, member, at, closesAt, false, access);
  await markSession(store, sessionId, 'issued');
  await updateCall(store, member, { sessionId, status: 'started' }, at, access);
  return sessionId;
}

test('unconfirmed, missing and non-pilot Identity users are denied', () => {
  assert.throws(() => assertMember(null), /sign_in_required/);
  assert.throws(() => assertMember({ id: 'user', roles: ['pilot'] }), /sign_in_required/);
  assert.throws(
    () => assertMember({ id: 'user', confirmedAt: 'date', roles: [] }),
    /invitation_required/,
  );
  assert.equal(
    assertMember({ id: 'user', confirmedAt: 'date', roles: ['pilot'] }),
    memberKey('user'),
  );
});
test('cross-origin and missing Origin requests are denied', () => {
  for (const origin of [undefined, 'https://attacker.invalid']) {
    assert.throws(
      () =>
        assertSameOrigin(
          new Request('https://tsuko.example/api/session', { headers: origin ? { origin } : {} }),
        ),
      /origin_rejected/,
    );
  }
  assert.doesNotThrow(() =>
    assertSameOrigin(
      new Request('https://tsuko.example/api/session', {
        headers: { origin: 'https://tsuko.example' },
      }),
    ),
  );
});
test('atomic writes give the one line to only one of twelve people starting at once', async () => {
  const store = new MemoryStore();
  let calls = 0;
  const config = {
    ...options(store),
    fetcher: (async () => {
      calls++;
      return Response.json({
        signed_url:
          'wss://api.elevenlabs.io/v1/convai/conversation?agent_id=fixed-agent&conversation_signature=fake-offline-signature',
      });
    }) as typeof fetch,
  };
  const results = await Promise.allSettled(
    Array.from({ length: 12 }, (_, i) => issueVoiceToken({ ...config, member: `member-${i}` })),
  );
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(calls, 1);
  // It holds the place, but nothing counts until the call connects.
  assert.equal(Object.keys(store.state!.sessions).length, 1);
  assert.deepEqual(store.state?.daily, {});
});
const { perDay } = PILOT_LIMITS;
test("a pilot member has no limit of their own, only the day's calls", async () => {
  const store = new MemoryStore();
  for (let i = 0; i < perDay; i++) await connect(store, 'a', now + i * LEASE_GAP);
  await assert.rejects(() => reserve(store, 'a', now + perDay * LEASE_GAP, end), /daily_limit/);
  await connect(store, 'a', now + 86_400_000);
  assert.deepEqual(store.state!.members.a, { used: perDay + 1 });
});
test('the pilot caps connected calls per Brussels day, with the next-day reset', async () => {
  const store = new MemoryStore();
  // Spread across the pilot's ten places.
  for (let i = 0; i < perDay; i++) await connect(store, String(i % 10), now + i * LEASE_GAP);
  await assert.rejects(() => reserve(store, '0', now + perDay * LEASE_GAP, end), /daily_limit/);
  await reserve(store, '0', now + 86_400_000, end);
  assert.equal(dayKey(Date.UTC(2026, 9, 3, 22, 30)), '2026-10-04');
});
test('ten-member cohort cap is enforced independently of daily usage', async () => {
  const store = new MemoryStore();
  await transaction(store, state => {
    for (let i = 0; i < 10; i++) state.members[String(i)] = { used: 1 };
  });
  await assert.rejects(() => reserve(store, 'eleven', now, end), /pilot_full/);
  await reserve(store, '1', now, end);
});
test('expired or unconfigured pilot date fails closed', async () => {
  for (const closesAt of [now, now - 1, NaN])
    await assert.rejects(() => reserve(new MemoryStore(), 'a', now, closesAt), /pilot_closed/);
});
test('the referee for the four marks is off until an agent is set, and can be turned off', () => {
  assert.equal(refereeAgent(undefined), '');
  assert.equal(refereeAgent(' '), '');
  assert.equal(refereeAgent('agent_other'), 'agent_other');
  assert.equal(refereeAgent('off'), '');
});
test('a referee URL is signed for the referee agent only, and any failure just means no marks', async () => {
  const signed =
    'wss://api.elevenlabs.io/v1/convai/conversation?agent_id=referee&conversation_signature=fake-offline-signature';
  const reply = (body: unknown, status = 200) =>
    (async (url: string | URL | Request, init?: RequestInit) => {
      const target = new URL(String(url));
      assert.equal(
        target.origin + target.pathname,
        'https://api.elevenlabs.io/v1/convai/conversation/get-signed-url',
      );
      assert.equal(target.searchParams.get('agent_id'), 'referee');
      assert.equal(target.searchParams.get('include_conversation_id'), 'true');
      assert.equal(new Headers(init?.headers).get('xi-api-key'), 'test-secret');
      assert.equal(init?.redirect, 'error');
      return Response.json(body, { status });
    }) as typeof fetch;
  assert.equal(
    await issueRefereeUrl({
      apiKey: ' test-secret ',
      agentId: 'referee',
      fetcher: reply({ signed_url: signed }),
    }),
    signed,
  );
  for (const fetcher of [
    reply({ detail: { status: 'agent_not_found' } }, 404),
    reply({ signed_url: signed.replace('agent_id=referee', 'agent_id=voice') }),
    reply({ signed_url: signed.replace('api.elevenlabs.io', 'attacker.invalid') }),
    reply({ signed_url: signed.replace('&conversation_signature=fake-offline-signature', '') }),
    reply({}),
    (async () => {
      throw new Error('offline');
    }) as typeof fetch,
  ])
    assert.equal(
      await issueRefereeUrl({ apiKey: 'test-secret', agentId: 'referee', fetcher }),
      undefined,
    );
});
test('each live call can claim one referee, for its own member and only while the call is fresh', async () => {
  const store = new MemoryStore();
  const { sessionId } = await issueVoiceToken(options(store));
  await assert.rejects(claimReferee(store, 'member-b', { sessionId }, now), /session_not_found/);
  await claimReferee(store, 'member-a', { sessionId }, now + 60_000);
  assert.equal(store.state!.sessions[sessionId].referee, true);
  await assert.rejects(
    claimReferee(store, 'member-a', { sessionId }, now + 61_000),
    /referee_used/,
  );
  const later = await issueVoiceToken({ ...options(store), now: now + 700_000 });
  await assert.rejects(
    claimReferee(store, 'member-a', { sessionId: later.sessionId }, now + 700_000 + 900_000),
    /session_not_found/,
  );
  for (const body of [{}, { sessionId: 'not-an-id' }, { sessionId, extra: true }])
    await assert.rejects(claimReferee(store, 'member-a', body, now), /invalid_body/);
  // A reserved session that never got its voice credential has no referee either.
  const reserved = new MemoryStore();
  const id = await reserve(reserved, 'member-a', now, end);
  await assert.rejects(
    claimReferee(reserved, 'member-a', { sessionId: id }, now),
    /session_not_found/,
  );
});
test('fixed provider IDs and no redirect follow; API secret stays server-side', async () => {
  const config = options();
  config.fetcher = (async (url, init) => {
    const target = new URL(String(url));
    assert.equal(target.origin, 'https://api.elevenlabs.io');
    assert.equal(target.pathname, '/v1/convai/conversation/get-signed-url');
    assert.equal(target.searchParams.get('include_conversation_id'), 'true');
    assert.equal(target.searchParams.get('agent_id'), 'fixed-agent');
    assert.equal(target.searchParams.get('branch_id'), 'fixed-branch');
    assert.equal(target.searchParams.get('version_id'), 'fixed-version');
    assert.equal(new Headers(init?.headers).get('xi-api-key'), 'test-secret');
    assert.equal(init?.redirect, 'error');
    return Response.json({
      signed_url:
        'wss://api.elevenlabs.io/v1/convai/conversation?agent_id=fixed-agent&conversation_signature=fake-offline-signature',
    });
  }) as typeof fetch;
  const reply = await issueVoiceToken(config);
  assert.equal(reply.maxDurationSeconds, 600);
  assert.ok(!JSON.stringify(reply).includes('test-secret'));
  assert.ok(!JSON.stringify(config.store.state).includes('fake-offline-signature'));
});
test('a call keeps the consent version the app named, and when; older builds name none', async () => {
  const store = new MemoryStore();
  const { sessionId } = await issueVoiceToken({
    ...options(store),
    consentVersion: CONSENT_VERSION,
  });
  const named = store.state!.sessions[sessionId];
  assert.equal(named.consentVersion, CONSENT_VERSION);
  assert.equal(named.consentedAt, now);
  const older = await issueVoiceToken({ ...options(store), now: now + 1 });
  const unnamed = store.state!.sessions[older.sessionId];
  assert.equal(unnamed.status, 'issued');
  assert.ok(!('consentVersion' in unnamed) && !('consentedAt' in unnamed));
});
test('a call request names a consent version or nothing at all', () => {
  assert.equal(parseConsent({}), undefined);
  assert.equal(parseConsent({ consentVersion: CONSENT_VERSION }), CONSENT_VERSION);
  for (const body of [
    { consentVersion: 20261012 },
    { consentVersion: 'yes' },
    { consentVersion: `${CONSENT_VERSION} ` },
    { consentVersion: CONSENT_VERSION, member: 'someone-else' },
    { consent: true },
  ])
    assert.throws(() => parseConsent(body), /invalid_body/);
});
test('a provider failure counts nothing and frees the place, without exposing details', async () => {
  const config = options();
  config.fetcher = (async () => {
    throw new Error('test-secret token=hidden');
  }) as typeof fetch;
  await assert.rejects(() => issueVoiceToken(config), { message: 'voice_unavailable' });
  assert.equal(Object.values(config.store.state!.sessions)[0].status, 'failed');
  assert.deepEqual(config.store.state!.daily, {});
  assert.deepEqual(config.store.state!.members, {});
  await reserve(config.store, 'another', now, end);
});
test('non-success and malformed provider responses do not issue credentials', async () => {
  for (const response of [
    new Response('secret', { status: 500 }),
    Response.json({ signed_url: 42 }),
    Response.json({ signed_url: '' }),
    Response.json({
      signed_url:
        'wss://attacker.invalid/v1/convai/conversation?agent_id=fixed-agent&conversation_signature=secret',
    }),
  ]) {
    const config = options();
    config.fetcher = (async () => response) as typeof fetch;
    await assert.rejects(() => issueVoiceToken(config), /voice_unavailable/);
  }
});
test('provider permission and credit failures expose only actionable categories', async () => {
  for (const [status, code] of [
    [401, 'voice_authentication_failed'],
    [402, 'voice_credits_required'],
    [403, 'voice_access_denied'],
    [404, 'voice_agent_not_found'],
    [422, 'voice_configuration_rejected'],
    [429, 'voice_provider_limit'],
  ] as const) {
    const config = options();
    config.fetcher = (async () =>
      new Response('private provider details', { status })) as typeof fetch;
    await assert.rejects(() => issueVoiceToken(config), { message: code });
    assert.ok(!JSON.stringify(config.store.state).includes('private provider details'));
  }
});
test('feedback requires ownership and an issued session', async () => {
  const store = new MemoryStore();
  const id = await reserve(store, 'a', now, end);
  const body = { sessionId: id, rating: 4, wouldReuse: true };
  await assert.rejects(() => saveFeedback(store, 'a', body, now), /session_not_found/);
  await markSession(store, id, 'issued');
  await assert.rejects(() => saveFeedback(store, 'b', body, now), /session_not_found/);
  await saveFeedback(store, 'a', body, now);
  assert.equal(store.state?.sessions[id].rating, 4);
  await assert.rejects(
    () => saveFeedback(store, 'a', body, now + 14 * 86_400_000),
    /session_not_found/,
  );
});
test('feedback rejects text, transcript and out-of-range values', async () => {
  for (const body of [
    { rating: 6 },
    { rating: 1.5 },
    { wouldReuse: 'yes' },
    { transcript: 'secret' },
  ]) {
    await assert.rejects(
      () =>
        saveFeedback(
          new MemoryStore(),
          'a',
          { sessionId: 'x'.repeat(36), rating: 4, wouldReuse: true, ...body },
          now,
        ),
      /invalid_feedback/,
    );
  }
});
test('reports need the reporter’s own issued session and keep only the reason and an optional note', async () => {
  const store = new MemoryStore();
  const id = await reserve(store, 'a', now, end);
  const body = { sessionId: id, reason: 'harmful', detail: '  It mocked my colleague.  ' };
  await assert.rejects(() => saveReport(store, 'a', body, now), /session_not_found/);
  await markSession(store, id, 'issued');
  await assert.rejects(() => saveReport(store, 'b', body, now), /session_not_found/);
  assert.deepEqual(await saveReport(store, 'a', body, now + 1), {
    sessionId: id,
    reason: 'harmful',
  });
  assert.deepEqual(store.state?.sessions[id].report, {
    reason: 'harmful',
    detail: 'It mocked my colleague.',
    at: now + 1,
  });
  await saveReport(store, 'a', { sessionId: id, reason: 'other', detail: '   ' }, now + 2);
  assert.deepEqual(store.state?.sessions[id].report, { reason: 'other', at: now + 2 });
  await assert.rejects(
    () => saveReport(store, 'a', { sessionId: id, reason: 'other' }, now + 14 * 86_400_000),
    /session_not_found/,
  );
});
test('reports reject unknown reasons, long notes and extra fields', async () => {
  for (const extra of [
    { reason: 'spam' },
    { detail: 'x'.repeat(501) },
    { detail: 42 },
    { transcript: 'secret' },
    { reason: undefined },
  ]) {
    await assert.rejects(
      () =>
        saveReport(
          new MemoryStore(),
          'a',
          { sessionId: 'x'.repeat(36), reason: 'harmful', ...extra },
          now,
        ),
      /invalid_report/,
    );
  }
});
test('JSON body limit and types are enforced', async () => {
  const request = (body: string, type = 'application/json') =>
    new Request('https://example.test', {
      method: 'POST',
      headers: { 'content-type': type },
      body,
    });
  assert.deepEqual(await readBody(request('{}')), {});
  await assert.rejects(() => readBody(request('x', 'text/plain')), /json_required/);
  await assert.rejects(() => readBody(request('{')), /invalid_json/);
  await assert.rejects(() => readBody(request('[]')), /invalid_body/);
  await assert.rejects(
    () => readBody(request(JSON.stringify({ x: 'x'.repeat(2100) }))),
    /body_too_large/,
  );
});
test("retention removes records without freeing the pilot's places", () => {
  const state = blankState();
  state.sessions.a = { member: 'a', createdAt: now, status: 'issued', rating: 5, wouldReuse: true };
  state.members.a = { used: 2 };
  state.daily[dayKey(now)] = 1;
  prune(state, now + 15 * 86_400_000, end);
  assert.deepEqual(state.sessions, {});
  assert.deepEqual(state.daily, {});
  assert.equal(state.members.a.used, 2);
  prune(state, end + 15 * 86_400_000, end);
  assert.deepEqual(state.members, {});
});
test("outside a running pilot, a member's record goes with their last session", () => {
  const members: MembersAccess = { mode: 'members', perPerson: null, perDay: 20, atOnce: 2 };
  for (const [closesAt, access] of [
    [end, members],
    [Number.NaN, members],
    [Number.NaN, undefined],
  ] as const) {
    const state = blankState();
    state.members = { a: { used: 1 }, b: { used: 3 } };
    state.sessions.old = { member: 'a', createdAt: now, status: 'started', startedAt: now };
    const later = now + 10 * 86_400_000;
    state.sessions.later = { member: 'b', createdAt: later, status: 'started', startedAt: later };
    prune(state, now + 15 * 86_400_000, closesAt, access);
    assert.deepEqual(state.members, { b: { used: 3 } });
    prune(state, later + 15 * 86_400_000, closesAt, access);
    assert.deepEqual(state.members, {});
  }
});
test('persistent contention fails safely instead of bypassing the quota', async () => {
  const store: AtomicStore = {
    getWithMetadata: async () => null,
    setJSON: async () => ({ modified: false }),
  };
  await assert.rejects(() => reserve(store, 'a', now, end), /please_retry/);
});

test('401 details distinguish invalid keys, missing permissions and credits safely', async () => {
  for (const [status, code] of [
    ['invalid_api_key', 'voice_key_rejected'],
    ['missing_permissions', 'voice_permission_denied'],
    ['quota_exceeded', 'voice_credits_required'],
    ['unknown_private_value', 'voice_authentication_failed'],
  ] as const) {
    const config = options();
    config.fetcher = (async () =>
      Response.json(
        { detail: { status, message: 'secret upstream detail' } },
        { status: 401 },
      )) as typeof fetch;
    await assert.rejects(() => issueVoiceToken(config), { message: code });
    assert.equal(config.store.state!.members['member-a'], undefined);
  }
});

test('a call counts when it connects; one that never connects counts nothing and frees its place', async () => {
  const store = new MemoryStore();
  const first = await reserve(store, 'a', now, end);
  await markSession(store, first, 'issued');
  // On the ready screen: the place is held, nothing is counted.
  await assert.rejects(() => reserve(store, 'b', now + 1, end), /pilot_busy/);
  // Cancelled: the place frees at once.
  await updateCall(store, 'a', { sessionId: first, status: 'cancelled' }, now + 2);
  assert.equal(store.state!.sessions[first].status, 'cancelled');
  const second = await reserve(store, 'b', now + 3, end);
  await markSession(store, second, 'issued');
  // Left without a word: the place lapses after the wait.
  await assert.rejects(() => reserve(store, 'c', now + 3 + WAIT_GAP - 1, end), /pilot_busy/);
  const third = await reserve(store, 'c', now + 3 + WAIT_GAP, end);
  await markSession(store, third, 'issued');
  assert.deepEqual(store.state!.daily, {});
  assert.deepEqual(store.state!.members, {});
  // Connected: it counts, takes a place and holds the line for the call's length.
  const at = now + 3 + WAIT_GAP + 60_000;
  await updateCall(store, 'c', { sessionId: third, status: 'started' }, at);
  assert.equal(store.state!.daily[dayKey(now)], 1);
  assert.deepEqual(store.state!.members.c, { used: 1 });
  await assert.rejects(() => reserve(store, 'd', at + LEASE_GAP - 1, end), /pilot_busy/);
  // Reported twice, or cancelled after it connected: still one call.
  await updateCall(store, 'c', { sessionId: third, status: 'started' }, at + 1);
  await updateCall(store, 'c', { sessionId: third, status: 'cancelled' }, at + 2);
  assert.equal(store.state!.daily[dayKey(now)], 1);
  assert.equal(store.state!.sessions[third].status, 'started');
  assert.ok(await reserve(store, 'd', at + LEASE_GAP, end));
});

test('only the member reports their own call, and only once it has its credential', async () => {
  const store = new MemoryStore();
  const id = await reserve(store, 'a', now, end);
  await assert.rejects(
    updateCall(store, 'a', { sessionId: id, status: 'started' }, now),
    /session_not_found/,
  );
  await markSession(store, id, 'issued');
  await assert.rejects(
    updateCall(store, 'b', { sessionId: id, status: 'started' }, now),
    /session_not_found/,
  );
  for (const body of [
    {},
    { sessionId: id },
    { sessionId: id, status: 'ended' },
    { sessionId: 'not-an-id', status: 'started' },
    { sessionId: id, status: 'started', extra: true },
  ])
    await assert.rejects(updateCall(store, 'a', body, now), /invalid_body/);
  const failed = await reserve(store, 'a', now + 1, end);
  await markSession(store, failed, 'failed');
  await assert.rejects(
    updateCall(store, 'a', { sessionId: failed, status: 'started' }, now + 2),
    /session_not_found/,
  );
  assert.deepEqual(store.state!.daily, {});
});

test("a member's new start replaces the call they left waiting, which still counts if it connects", async () => {
  const store = new MemoryStore();
  const first = await reserve(store, 'a', now, end);
  await markSession(store, first, 'issued');
  const second = await reserve(store, 'a', now + 1000, end);
  assert.equal(store.state!.sessions[first].status, 'cancelled');
  await markSession(store, second, 'issued');
  await assert.rejects(() => reserve(store, 'b', now + 2000, end), /pilot_busy/);
  await updateCall(store, 'a', { sessionId: first, status: 'started' }, now + 3000);
  assert.equal(store.state!.daily[dayKey(now)], 1);
});

test('availability reads the state without reserving or changing it', () => {
  const state = blankState();
  state.members.alice = { used: 1 };
  state.sessions.held = { member: 'bob', createdAt: now - 1000, status: 'issued' };
  const before = structuredClone(state);
  // Someone else's waiting call holds the line; the member's own doesn't stand in their way.
  assert.deepEqual(callAvailability(state, 'alice', now, end), {
    callsLeft: null,
    blockedReason: 'pilot_busy',
  });
  assert.equal(callAvailability(state, 'bob', now, end).blockedReason, null);
  assert.equal(callAvailability(state, 'alice', now - 1000 + WAIT_GAP, end).blockedReason, null);
  assert.deepEqual(state, before);
  state.daily[dayKey(now)] = perDay;
  assert.equal(callAvailability(state, 'alice', now, end).blockedReason, 'daily_limit');
  assert.equal(callAvailability(state, 'alice', end, end).blockedReason, 'pilot_closed');
  assert.deepEqual(callAvailability(null, 'new-member', now, end), {
    callsLeft: null,
    blockedReason: null,
  });
});

test("the App Review account is never blocked by pilot limits and never takes the pilot's capacity", async () => {
  assert.ok(isReviewer({ roles: ['reviewer'] }));
  assert.ok(!isReviewer({ roles: ['pilot'] }));
  assert.ok(!isReviewer(null));
  assert.equal(
    assertMember({ id: 'reviewer', confirmedAt: 'date', roles: ['reviewer'] }),
    memberKey('reviewer'),
  );
  const store = new MemoryStore();
  // Fill every pilot limit: ten members, the day's calls, and a call in progress.
  for (let i = 0; i < 10; i++)
    store.state = {
      ...(store.state ?? blankState()),
      members: { ...(store.state?.members ?? {}), [`m${i}`]: { used: 1 } },
    };
  store.state!.daily[dayKey(now)] = perDay;
  store.state!.sessions.busy = { member: 'm0', createdAt: now, status: 'started', startedAt: now };
  store.revision = 1;
  await assert.rejects(reserve(store, 'member-new', now, end), /pilot_full/);
  for (let call = 0; call < 4; call++) {
    const sessionId = await reserve(store, 'reviewer', now + call, end, true);
    await markSession(store, sessionId, 'issued');
    await updateCall(store, 'reviewer', { sessionId, status: 'started' }, now + call);
  }
  assert.equal(store.state!.daily[dayKey(now)], perDay);
  assert.equal(store.state!.members.reviewer, undefined);
  assert.equal(callAvailability(store.state, 'm1', now + 4, end).blockedReason, 'daily_limit');
  assert.deepEqual(callAvailability(store.state, 'reviewer', now, end, true), {
    callsLeft: null,
    blockedReason: null,
  });
  // It still closes with the pilot.
  await assert.rejects(reserve(store, 'reviewer', end + 1, end, true), /pilot_closed/);
  assert.equal(
    callAvailability(store.state, 'reviewer', end + 1, end, true).blockedReason,
    'pilot_closed',
  );
  const issued = await issueVoiceToken({ ...options(store), member: 'reviewer', reviewer: true });
  assert.ok(issued.signedUrl.startsWith('wss://'));
});

const members: MembersAccess = { mode: 'members', perPerson: 2, perDay: 4, atOnce: 2 };
test('members mode: any confirmed account takes part, without the pilot role', () => {
  assert.equal(
    assertMember({ id: 'someone', confirmedAt: 'date', roles: [] }, members),
    memberKey('someone'),
  );
  assert.throws(() => assertMember({ id: 'someone', roles: [] }, members), /sign_in_required/);
  assert.throws(
    () => assertMember({ id: 'someone', confirmedAt: 'date', roles: [] }),
    /invitation_required/,
  );
});
test('members mode: a limit per person counts connected calls and resets each Brussels day', async () => {
  const store = new MemoryStore();
  const open = Number.NaN;
  await connect(store, 'a', now, open, members);
  const failed = await reserve(store, 'a', now + LEASE_GAP, open, false, members);
  await markSession(store, failed, 'failed');
  const dropped = await reserve(store, 'a', now + LEASE_GAP + 1, open, false, members);
  await markSession(store, dropped, 'issued');
  await updateCall(store, 'a', { sessionId: dropped, status: 'cancelled' }, now + LEASE_GAP + 2);
  assert.deepEqual(callAvailability(store.state, 'a', now + 2 * LEASE_GAP, open, false, members), {
    callsLeft: 1,
    blockedReason: null,
  });
  await connect(store, 'a', now + 2 * LEASE_GAP, open, members);
  await assert.rejects(
    reserve(store, 'a', now + 3 * LEASE_GAP, open, false, members),
    /daily_allowance_used/,
  );
  assert.equal(
    callAvailability(store.state, 'a', now + 3 * LEASE_GAP, open, false, members).blockedReason,
    'daily_allowance_used',
  );
  assert.equal(store.state!.daily[dayKey(now)], 2);
  // Tomorrow the person starts again.
  assert.ok(await reserve(store, 'a', now + 86_400_000, open, false, members));
  assert.deepEqual(store.state!.members, {});
});
test('members mode: the day cap and calls at once hold across people; leases expire', async () => {
  const store = new MemoryStore();
  const open = Number.NaN;
  await connect(store, 'a', now, open, members);
  await connect(store, 'b', now + 1, open, members);
  await assert.rejects(reserve(store, 'c', now + 2, open, false, members), /service_busy/);
  assert.equal(
    callAvailability(store.state, 'c', now + 2, open, false, members).blockedReason,
    'service_busy',
  );
  await connect(store, 'c', now + LEASE_GAP, open, members);
  await connect(store, 'd', now + LEASE_GAP + 1, open, members);
  await assert.rejects(
    reserve(store, 'e', now + 2 * LEASE_GAP, open, false, members),
    /service_daily_limit/,
  );
  // App Review is outside every limit and takes no capacity.
  for (let call = 0; call < 3; call++)
    assert.ok(await reserve(store, 'reviewer', now + 2 * LEASE_GAP + call, open, true, members));
  assert.equal(store.state!.daily[dayKey(now)], 4);
  assert.equal(
    callAvailability(store.state, 'f', now + 86_400_000, open, false, members).blockedReason,
    null,
  );
});
test('members mode: the end date is optional, and closes calls when it is set', async () => {
  const store = new MemoryStore();
  assert.ok(await reserve(store, 'a', now, Number.NaN, false, members));
  await assert.rejects(reserve(store, 'b', end, end, false, members), /service_closed/);
  await assert.rejects(reserve(store, 'reviewer', end, end, true, members), /service_closed/);
  assert.equal(
    callAvailability(store.state, 'b', end, end, false, members).blockedReason,
    'service_closed',
  );
  assert.equal(callAvailability(null, 'b', now, Number.NaN, false, members).blockedReason, null);
});
test("members mode without a limit per person: a call waiting to connect holds one of the day's calls", async () => {
  const wide: MembersAccess = { mode: 'members', perPerson: null, perDay: 2, atOnce: 3 };
  const store = new MemoryStore();
  const open = Number.NaN;
  await connect(store, 'a', now, open, wide);
  const waiting = await reserve(store, 'b', now + 1, open, false, wide);
  await markSession(store, waiting, 'issued');
  // The day's last call is promised to b until it connects or lapses: c waits rather than seeing
  // the day as over.
  assert.deepEqual(callAvailability(store.state, 'c', now + 2, open, false, wide), {
    callsLeft: null,
    blockedReason: 'service_busy',
  });
  await updateCall(store, 'b', { sessionId: waiting, status: 'cancelled' }, now + 3, wide);
  await connect(store, 'c', now + 4, open, wide);
  assert.equal(
    callAvailability(store.state, 'd', now + 5, open, false, wide).blockedReason,
    'service_daily_limit',
  );
});
test("App Review's calls never count, connected or not", async () => {
  for (const access of [undefined, members]) {
    const store = new MemoryStore();
    await connect(store, 'a', now, end, access);
    const review = await reserve(store, 'reviewer', now + 1, end, true, access);
    await markSession(store, review, 'issued');
    await updateCall(store, 'reviewer', { sessionId: review, status: 'started' }, now + 2, access);
    assert.equal(store.state!.daily[dayKey(now)], 1);
    assert.equal(store.state!.members.reviewer, undefined);
  }
});
test('operators see reports newest first, with saved text only while the person keeps it', async () => {
  assert.ok(isAdmin({ roles: ['admin'] }));
  assert.ok(!isAdmin({ roles: ['pilot', 'reviewer'] }));
  assert.ok(!isAdmin(null));
  const store = new MemoryStore();
  const kept = await reserve(store, 'a', now, end);
  await markSession(store, kept, 'issued');
  const plain = await reserve(store, 'b', now + 660_001, end);
  await markSession(store, plain, 'issued');
  const quiet = await reserve(store, 'c', now + 1_320_002, end);
  await markSession(store, quiet, 'issued');
  store.state!.sessions[kept].conversation = {
    sessionId: kept,
    revision: 1,
    language: 'en',
    complete: true,
    createdAt: now,
    expiresAt: end,
    updatedAt: now,
    lines: [
      { id: '1', role: 'user', message: 'My fictional idea' },
      { id: '2', role: 'agent', message: 'What would you test first?' },
    ],
  };
  await saveReport(
    store,
    'a',
    { sessionId: kept, reason: 'harmful', detail: 'It was rude.' },
    now + 10,
  );
  await saveReport(store, 'b', { sessionId: plain, reason: 'not_working' }, now + 20);
  assert.deepEqual(listReports(store.state, now + 30), [
    {
      sessionId: plain,
      reason: 'not_working',
      reportedAt: now + 20,
      startedAt: now + 660_001,
      conversation: null,
    },
    {
      sessionId: kept,
      reason: 'harmful',
      detail: 'It was rude.',
      reportedAt: now + 10,
      startedAt: now,
      conversation: [
        { role: 'user', message: 'My fictional idea' },
        { role: 'agent', message: 'What would you test first?' },
      ],
    },
  ]);
  // Deleting the conversation removes its text from the report; the report itself stays.
  store.state!.sessions[kept].historyDeleted = true;
  delete store.state!.sessions[kept].conversation;
  assert.equal(
    listReports(store.state, now + 30).find(report => report.sessionId === kept)?.conversation,
    null,
  );
  assert.deepEqual(
    listReports(store.state, now + 14 * 86_400_000 + 1_000_000).map(report => report.sessionId),
    [],
  );
  assert.deepEqual(listReports(null, now), []);
});

test('credentials issued but never reported as connected still run out', async () => {
  const store = new MemoryStore();
  const members: MembersAccess = { mode: 'members', perPerson: 1, perDay: 3, atOnce: 3 };
  // A client that never sends PATCH started: each new start replaces the last waiting one.
  for (let i = 0; i < 2; i++) {
    const id = await reserve(store, 'a', now + i, end, false, members);
    await markSession(store, id, 'issued');
  }
  await assert.rejects(
    () => reserve(store, 'a', now + 2, end, false, members),
    /daily_allowance_used/,
  );
  // Without a per-person limit, the day's tickets cap everyone at twice the daily calls.
  const open: MembersAccess = { mode: 'members', perPerson: null, perDay: 2, atOnce: 3 };
  const shared = new MemoryStore();
  for (let i = 0; i < 4; i++) {
    const id = await reserve(shared, 'b', now + i, end, false, open);
    await markSession(shared, id, 'issued');
  }
  await assert.rejects(
    () => reserve(shared, 'c', now + 5, end, false, open),
    /service_daily_limit/,
  );
});
