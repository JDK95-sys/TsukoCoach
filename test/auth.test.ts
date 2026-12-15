import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { handleAuthCallback } from '../src/auth.ts';

// The website open at an address, with the cookies and storage the Identity SDKs keep a session in.
function page(t: TestContext, hash: string) {
  const location = { origin: 'https://tsuko.example', pathname: '/', search: '', hash };
  const cookies: string[] = [];
  const storage = new Map<string, string>();
  const globals: Record<string, unknown> = {
    window: { location, addEventListener() {}, removeEventListener() {} },
    location,
    history: {
      replaceState: (_state: unknown, _title: string, url: string) => {
        location.hash = new URL(url, location.origin).hash;
      },
    },
    document: {
      get cookie() {
        return '';
      },
      set cookie(value: string) {
        cookies.push(value);
      },
    },
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => void storage.set(key, value),
      removeItem: (key: string) => void storage.delete(key),
    },
  };
  for (const [key, value] of Object.entries(globals)) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() =>
      descriptor
        ? Object.defineProperty(globalThis, key, descriptor)
        : Reflect.deleteProperty(globalThis, key),
    );
  }
  return { location, cookies, storage };
}

test('a link carrying an access token never signs the visitor in to the account that made it', async t => {
  // Tsuko has no external sign-in, so such a link only comes from someone handing out their own
  // session. Accepting it would save the visitor's conversations where that person can read them.
  // An accepted session schedules its refresh; fake timers keep that from holding the run open.
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const someoneElse = { id: 'someone-else', confirmed_at: '2026-10-03T12:00:00Z' };
  const claims = { sub: someoneElse.id, exp: Math.floor(Date.now() / 1000) + 3600 };
  const token = [{ alg: 'none' }, claims]
    .map(part => Buffer.from(JSON.stringify(part)).toString('base64url'))
    .concat('test-signature')
    .join('.');
  const visit = page(
    t,
    `#access_token=${token}&refresh_token=someone-elses-refresh&token_type=bearer&expires_in=3600`,
  );
  const identity = t.mock.method(globalThis, 'fetch', async () => Response.json(someoneElse));
  assert.equal(await handleAuthCallback(), null);
  assert.equal(identity.mock.callCount(), 0);
  assert.deepEqual(visit.cookies, []);
  assert.equal(visit.storage.size, 0);
  // The token leaves the address bar, as Identity's own links do once they're used.
  assert.equal(visit.location.hash, '');
});
