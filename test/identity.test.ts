import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { getUser } from '@netlify/identity';
import type { Context } from '@netlify/functions';
import { readIdentity } from '../netlify/functions/_shared/identity.ts';
import { assertAccount, assertMember } from '../netlify/functions/_shared/pilot.ts';
import statusHandler from '../netlify/functions/status.mts';
import sessionHandler from '../netlify/functions/session.mts';
import feedbackHandler from '../netlify/functions/feedback.mts';
import reportHandler from '../netlify/functions/report.mts';
import reportsHandler from '../netlify/functions/reports.mts';
import historyHandler from '../netlify/functions/history.mts';
import voiceCheckHandler from '../netlify/functions/voice-check.mts';
import { CONSENT_VERSION } from '../src/consent.ts';

const identityUrl = 'https://tsuko.example/.netlify/identity';
const confirmed = {
  id: 'member-1',
  confirmed_at: '2026-10-03T12:00:00Z',
  app_metadata: { roles: ['pilot'] },
};
const context = (cookie?: string) =>
  ({ cookies: { get: (name: string) => (name === 'nf_jwt' ? cookie : undefined) } }) as Context;

function runtime(t: TestContext, env: Record<string, string | undefined> = {}) {
  const descriptors = ['Netlify', 'netlifyIdentityContext'].map(
    key => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  );
  Object.defineProperty(globalThis, 'netlifyIdentityContext', {
    configurable: true,
    value: {
      url: identityUrl,
      token: 'fake-platform-operator-token',
      user: { sub: confirmed.id, app_metadata: { roles: ['pilot'] } },
    },
  });
  Object.defineProperty(globalThis, 'Netlify', {
    configurable: true,
    value: {
      context: {
        ...context('fake-user-token'),
        url: new URL('https://tsuko.example/api/status'),
      },
      env: {
        get: (name: string) =>
          (
            ({
              TSUKO_VOICE_ENABLED: 'true',
              ELEVENLABS_API_KEY: 'test-only-key',
              ELEVENLABS_AGENT_ID: 'test-agent',
              TSUKO_PILOT_ENDS_AT: new Date(Date.now() + 86400000).toISOString(),
              ...env,
            }) as Record<string, string | undefined>
          )[name],
      },
    },
  });
  t.after(() => {
    for (const [key, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  });
}

test('reproduces SDK operator-token precedence and verifies the actual user cookie instead', async t => {
  runtime(t);
  const credentials: string[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: unknown, options: RequestInit) => {
    const bearer = new Headers(options.headers).get('Authorization')!;
    credentials.push(bearer);
    return bearer === 'Bearer fake-user-token'
      ? Response.json(confirmed)
      : Response.json({}, { status: 401 });
  });
  const sdkUser = await getUser();
  assert.equal(sdkUser?.confirmedAt, undefined);
  assert.equal(credentials[0], 'Bearer fake-platform-operator-token');
  const actual = await readIdentity(context('fake-user-token'));
  assert.equal(actual.state, 'verified');
  assert.equal(actual.user?.id, confirmed.id);
  assert.equal(credentials[1], 'Bearer fake-user-token');
  assert.ok(assertMember(actual.user));
});

test('operator token and platform claims alone never authenticate a missing user session', async t => {
  runtime(t);
  const fetcher = t.mock.fn(async () => {
    throw new Error('No user cookie must mean no verification request');
  });
  assert.deepEqual(await readIdentity(context(), fetcher as typeof fetch), {
    user: null,
    state: 'signed_out',
  });
  assert.equal(fetcher.mock.callCount(), 0);
});

test('forged and expired cookies are rejected by Identity, never decoded into authority', async t => {
  runtime(t);
  for (const token of ['forged.jwt.signature', 'expired.jwt.signature']) {
    const result = await readIdentity(context(token), async () =>
      Response.json({}, { status: 401 }),
    );
    assert.equal(result.state, 'invalid_session');
    assert.throws(() => assertAccount(result.user), /sign_in_required/);
  }
});

test('unconfirmed accounts stay blocked and current server-controlled roles govern pilot access', async t => {
  runtime(t);
  const unconfirmed = await readIdentity(context('fake-user-token'), async () =>
    Response.json({ ...confirmed, confirmed_at: null }),
  );
  assert.equal(unconfirmed.state, 'unconfirmed');
  assert.throws(() => assertAccount(unconfirmed.user), /sign_in_required/);
  const allowed = await readIdentity(context('fake-user-token'), async () =>
    Response.json(confirmed),
  );
  assert.ok(assertMember(allowed.user));
  const revoked = await readIdentity(context('fake-user-token'), async () =>
    Response.json({
      ...confirmed,
      app_metadata: { roles: [] },
      user_metadata: { roles: ['pilot'] },
    }),
  );
  assert.ok(assertAccount(revoked.user));
  assert.throws(() => assertMember(revoked.user), /invitation_required/);
});

test('verification uses a trusted endpoint, no redirects and no cache, with credentials isolated per request', async t => {
  runtime(t);
  const fetcher: typeof fetch = async (url, options) => {
    assert.equal(String(url), identityUrl + '/user');
    assert.equal(options?.redirect, 'error');
    assert.equal(options?.cache, 'no-store');
    assert.ok(options?.signal);
    const header = new Headers(options?.headers).get('Authorization');
    return Response.json({
      ...confirmed,
      id: header === 'Bearer member-a-token' ? 'member-a' : 'member-b',
    });
  };
  const [a, b] = await Promise.all([
    readIdentity(context('member-a-token'), fetcher),
    readIdentity(context('member-b-token'), fetcher),
  ]);
  assert.equal(a.user?.id, 'member-a');
  assert.equal(b.user?.id, 'member-b');
});

test('network errors, invalid upstream responses and oversized cookies fail closed', async t => {
  runtime(t);
  const replies = [
    async () => {
      throw new Error('offline');
    },
    async () => Response.json({}, { status: 503 }),
    async () => new Response('<html>error</html>'),
    async () => Response.json({ id: null }),
  ];
  for (const fetcher of replies)
    assert.deepEqual(await readIdentity(context('fake-user-token'), fetcher), {
      user: null,
      state: 'identity_unavailable',
    });
  assert.equal((await readIdentity(context('x'.repeat(17000)))).state, 'invalid_session');
});

test('the real status handler confirms a user even when the platform provides an operator token', async t => {
  runtime(t);
  t.mock.method(globalThis, 'fetch', async (url: string | URL, options?: RequestInit) => {
    if (String(url).endsWith('/settings'))
      return Response.json({ disable_signup: true, autoconfirm: false });
    assert.equal(new Headers(options?.headers).get('Authorization'), 'Bearer fake-user-token');
    return Response.json(confirmed);
  });
  const response = await statusHandler(
    new Request('https://tsuko.example/api/status'),
    context('fake-user-token'),
  );
  const body = await response.json();
  assert.equal(body.signedIn, true);
  assert.equal(body.invited, true);
  assert.equal(body.authState, 'verified');
  assert.equal(body.user, undefined);
  assert.equal(body.token, undefined);
});

test('all protected handlers reject missing, forged and unconfirmed sessions before touching stored data or voice', async t => {
  runtime(t);
  const origin = 'https://tsuko.example';
  for (const mode of ['missing', 'forged', 'unconfirmed'] as const) {
    const mock = t.mock.method(globalThis, 'fetch', async () =>
      mode === 'forged'
        ? Response.json({}, { status: 401 })
        : Response.json({ ...confirmed, confirmed_at: null }),
    );
    const ctx = context(mode === 'missing' ? undefined : 'fake-user-token');
    for (const [path, handler] of [
      ['session', sessionHandler],
      ['feedback', feedbackHandler],
      ['report', reportHandler],
    ] as const) {
      const response = await handler(
        new Request(`${origin}/api/${path}`, {
          method: 'POST',
          headers: { Origin: origin, 'Content-Type': 'application/json' },
          body: '{}',
        }),
        ctx,
      );
      assert.equal(response.status, 401, `${path}: ${mode}`);
    }
    assert.equal((await historyHandler(new Request(`${origin}/api/history`), ctx)).status, 401);
    assert.equal(
      (
        await historyHandler(
          new Request(`${origin}/api/history`, {
            method: 'PATCH',
            headers: { Origin: origin, 'Content-Type': 'application/json' },
            body: '{}',
          }),
          ctx,
        )
      ).status,
      401,
    );
    assert.equal(
      (await voiceCheckHandler(new Request(`${origin}/api/voice-check`), ctx)).status,
      401,
    );
    mock.mock.restore();
  }
});

test('note writes reject cross-origin requests before verifying identity or touching saved text', async t => {
  runtime(t);
  const fetcher = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('must not be reached');
  });
  for (const headers of [
    new Headers({ 'Content-Type': 'application/json' }),
    new Headers({ 'Content-Type': 'application/json', Origin: 'https://another.example' }),
  ]) {
    const result = await historyHandler(
      new Request('https://tsuko.example/api/history', {
        method: 'PATCH',
        headers,
        body: '{}',
      }),
      context('fake-user-token'),
    );
    assert.equal(result.status, 403);
  }
  assert.equal(fetcher.mock.callCount(), 0);
});

test('open registration cannot hide a verified account or history; voice remains gated', async t => {
  runtime(t);
  t.mock.method(globalThis, 'fetch', async (url: string | URL) =>
    String(url).endsWith('/settings')
      ? Response.json({ disable_signup: false, autoconfirm: false })
      : Response.json(confirmed),
  );
  const response = await statusHandler(
    new Request('https://tsuko.example/api/status'),
    context('fake-user-token'),
  );
  const body = await response.json();
  assert.equal(body.signedIn, true);
  assert.equal(body.invited, true);
  assert.equal(body.ready, false);
  assert.equal(body.voiceBlockReason, 'pilot_configuration_required');
  const session = await sessionHandler(
    new Request('https://tsuko.example/api/session', {
      method: 'POST',
      headers: { Origin: 'https://tsuko.example', 'Content-Type': 'application/json' },
      body: '{}',
    }),
    context('fake-user-token'),
  );
  assert.equal(session.status, 503);
  assert.equal((await session.json()).error, 'pilot_configuration_required');
});

test('settings failure cannot falsely sign out an independently verified account', async t => {
  runtime(t);
  t.mock.method(globalThis, 'fetch', async (url: string | URL) =>
    String(url).endsWith('/settings')
      ? Response.json({}, { status: 503 })
      : Response.json(confirmed),
  );
  const body = await (
    await statusHandler(new Request('https://tsuko.example/api/status'), context('fake-user-token'))
  ).json();
  assert.equal(body.signedIn, true);
  assert.equal(body.invited, true);
  assert.equal(body.ready, false);
  assert.equal(body.voiceBlockReason, 'identity_unavailable');
});

test('the iOS app signs in with a bearer token from its own origin only, and gets CORS access', async t => {
  runtime(t);
  const app = 'capacitor://localhost',
    bearer = 'Bearer app-user-token';
  t.mock.method(globalThis, 'fetch', async (url: string | URL, options?: RequestInit) => {
    if (String(url).endsWith('/settings'))
      return Response.json({ disable_signup: true, autoconfirm: false });
    return new Headers(options?.headers).get('Authorization') === bearer
      ? Response.json(confirmed)
      : Response.json({}, { status: 401 });
  });
  const status = (headers: Record<string, string>) =>
    statusHandler(new Request('https://tsuko.example/api/status', { headers }), context());
  const fromApp = await status({ Origin: app, Authorization: bearer });
  assert.equal((await fromApp.json()).signedIn, true);
  assert.equal(fromApp.headers.get('Access-Control-Allow-Origin'), app);
  // The same token from any other origin is ignored, and that origin gets no CORS access.
  const elsewhere = await status({ Origin: 'https://another.example', Authorization: bearer });
  assert.equal((await elsewhere.json()).signedIn, false);
  assert.equal(elsewhere.headers.get('Access-Control-Allow-Origin'), null);
  const preflight = await statusHandler(
    new Request('https://tsuko.example/api/status', {
      method: 'OPTIONS',
      headers: { Origin: app },
    }),
    context(),
  );
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers.get('Access-Control-Allow-Headers') ?? '', /Authorization/);
  const foreignPreflight = await statusHandler(
    new Request('https://tsuko.example/api/status', {
      method: 'OPTIONS',
      headers: { Origin: 'https://another.example' },
    }),
    context(),
  );
  assert.equal(foreignPreflight.status, 405);
});

test('writes from the app origin need the bearer token; the origin alone is refused before any lookup', async t => {
  runtime(t);
  const fetcher = t.mock.method(globalThis, 'fetch', async () => Response.json(confirmed));
  const write = (headers: Record<string, string>) =>
    historyHandler(
      new Request('https://tsuko.example/api/history', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: '{}',
      }),
      context(),
    );
  assert.equal((await write({ Origin: 'capacitor://localhost' })).status, 403);
  assert.equal(fetcher.mock.callCount(), 0);
  // With the token it passes the origin check and the token is verified with Identity.
  const withToken = await write({
    Origin: 'capacitor://localhost',
    Authorization: 'Bearer app-user-token',
  });
  assert.notEqual(withToken.status, 403);
  assert.notEqual(withToken.status, 401);
  assert.equal(fetcher.mock.callCount(), 1);
  assert.equal(
    new Headers((fetcher.mock.calls[0].arguments[1] as RequestInit).headers).get('Authorization'),
    'Bearer app-user-token',
  );
});

test('members mode: open registration is allowed, any confirmed account takes part, and the end date is optional', async t => {
  runtime(t, {
    TSUKO_ACCESS: 'members',
    TSUKO_CALLS_PER_PERSON: '3',
    TSUKO_PILOT_ENDS_AT: undefined,
  });
  const plain = { ...confirmed, app_metadata: { roles: [] } };
  t.mock.method(globalThis, 'fetch', async (url: string | URL) =>
    String(url).endsWith('/settings')
      ? Response.json({ disable_signup: false, autoconfirm: false })
      : Response.json(plain),
  );
  const body = await (
    await statusHandler(new Request('https://tsuko.example/api/status'), context('fake-user-token'))
  ).json();
  assert.equal(body.access, 'members');
  assert.equal(body.signupOpen, true);
  assert.equal(body.callsPerPerson, 3);
  assert.equal(body.ready, true);
  assert.equal(body.voiceBlockReason, null);
  assert.equal(body.signedIn, true);
  assert.equal(body.invited, true);
  // The session endpoint no longer refuses open registration or a missing role; it goes on to storage,
  // which this test has none of.
  const origin = 'https://tsuko.example';
  const response = await sessionHandler(
    new Request(`${origin}/api/session`, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: '{}',
    }),
    context('fake-user-token'),
  );
  const { error } = await response.json();
  assert.ok(
    !['pilot_configuration_required', 'invitation_required', 'pilot_preparing'].includes(error),
    error,
  );
});

test('a call request carries the consent version, or an empty body from older builds', async t => {
  runtime(t);
  const origin = 'https://tsuko.example';
  const post = async (body: unknown) => {
    const response = await sessionHandler(
      new Request(`${origin}/api/session`, {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
      context(),
    );
    return [response.status, (await response.json()).error];
  };
  // Both reach the sign-in check; anything else is refused before it.
  for (const body of [{}, { consentVersion: CONSENT_VERSION }])
    assert.deepEqual(await post(body), [401, 'sign_in_required']);
  for (const body of [
    { consentVersion: 'yes' },
    { consentVersion: CONSENT_VERSION, x: 1 },
    { x: 1 },
  ])
    assert.deepEqual(await post(body), [400, 'invalid_body']);
});

test('a mistyped limit falls back to its default: none per person, 20 a day', async t => {
  runtime(t, { TSUKO_ACCESS: 'members', TSUKO_CALLS_PER_PERSON: 'lots', TSUKO_CALLS_PER_DAY: '0' });
  const { configuration } = await import('../netlify/functions/_shared/platform.ts');
  assert.deepEqual(configuration().access, {
    mode: 'members',
    perPerson: null,
    perDay: 20,
    atOnce: 2,
  });
});

test('only operators can read reports, and the check comes before any stored data', async t => {
  runtime(t);
  const request = () => new Request('https://tsuko.example/api/reports');
  t.mock.method(globalThis, 'fetch', async () => Response.json(confirmed));
  // Signed out, then a confirmed pilot member without the admin role. Neither reaches storage, which this test has none of.
  assert.deepEqual(
    [
      (await reportsHandler(request(), context())).status,
      (await (await reportsHandler(request(), context())).json()).error,
    ],
    [401, 'sign_in_required'],
  );
  const member = await reportsHandler(request(), context('fake-user-token'));
  assert.deepEqual([member.status, (await member.json()).error], [403, 'admin_required']);
  assert.equal(
    (
      await reportsHandler(
        new Request('https://tsuko.example/api/reports', { method: 'POST' }),
        context('fake-user-token'),
      )
    ).status,
    405,
  );
});
