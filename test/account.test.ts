import test from 'node:test';
import assert from 'node:assert/strict';
import deleteAccount from '../netlify/functions/account.mts';
import type { Context } from '@netlify/functions';

// The guards run before any storage or Identity call, so these need no network.
const context = { cookies: { get: () => undefined } } as unknown as Context;
const request = (init: RequestInit & { origin?: string } = {}) =>
  new Request('https://tsuko.example/api/account', {
    method: 'DELETE',
    body: JSON.stringify({ confirm: 'delete-account' }),
    ...init,
    headers: {
      'content-type': 'application/json',
      ...(init.origin === undefined
        ? { origin: 'https://tsuko.example' }
        : init.origin
          ? { origin: init.origin }
          : {}),
      ...init.headers,
    },
  });
const error = async (response: Response) => [response.status, (await response.json()).error];

test('account deletion accepts only a same-origin DELETE with the explicit confirmation', async () => {
  assert.deepEqual(await error(await deleteAccount(request({ method: 'POST' }), context)), [
    405,
    'method_not_allowed',
  ]);
  assert.deepEqual(await error(await deleteAccount(request({ origin: '' }), context)), [
    403,
    'origin_rejected',
  ]);
  assert.deepEqual(
    await error(await deleteAccount(request({ origin: 'https://elsewhere.example' }), context)),
    [403, 'origin_rejected'],
  );
  assert.deepEqual(
    await error(
      await deleteAccount(request({ body: JSON.stringify({ confirm: 'yes' }) }), context),
    ),
    [400, 'invalid_request'],
  );
  assert.deepEqual(
    await error(
      await deleteAccount(
        request({ body: JSON.stringify({ confirm: 'delete-account', id: 'someone-else' }) }),
        context,
      ),
    ),
    [400, 'invalid_request'],
  );
});

test('account deletion needs a signed-in person; it never acts on a request field', async () => {
  assert.deepEqual(await error(await deleteAccount(request(), context)), [401, 'sign_in_required']);
});
