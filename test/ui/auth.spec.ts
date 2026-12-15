import { test, expect, type Page } from '@playwright/test';

// Exercise the real installed Identity SDK. Only the HTTP service is simulated;
// readiness depends on the cookie the SDK actually sends to our server.
async function identityService(
  page: Page,
  options: { pilot?: boolean; holdInitialStatus?: boolean; inviteUsed?: boolean } = {},
) {
  const email = 'pilot@example.test';
  const password = 'Fictional-test-password-42!';
  const user = {
    id: 'test-member',
    email,
    confirmed_at: '2026-10-03T12:00:00Z',
    app_metadata: { roles: options.pilot === false ? [] : ['pilot'] },
    user_metadata: {},
  };
  const token = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${Buffer.from(
    JSON.stringify({
      sub: user.id,
      email,
      exp: Math.floor(Date.now() / 1000) + 3600,
      app_metadata: user.app_metadata,
    }),
  ).toString('base64url')}.test-signature`;
  const state = {
    inviteUsed: options.inviteUsed ?? false,
    verifications: 0,
    logins: 0,
    failLogin: false,
    statusRequests: 0,
  };
  let releaseInitial = () => {};
  const initialGate = new Promise<void>(resolve => {
    releaseInitial = resolve;
  });
  await page.route('**/.netlify/identity/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const tokenResponse = {
      access_token: token,
      refresh_token: 'fake-refresh-token-for-local-tests',
      token_type: 'bearer',
      expires_in: 3600,
    };
    if (path.endsWith('/verify')) {
      state.verifications++;
      if (state.inviteUsed)
        return route.fulfill({ status: 422, json: { msg: 'Invite already used' } });
      if (request.postDataJSON().type !== 'recovery')
        expect(request.postDataJSON().password).toBe(password);
      state.inviteUsed = true;
      return route.fulfill({ json: tokenResponse });
    }
    if (path.endsWith('/token')) {
      state.logins++;
      if (state.failLogin)
        return route.fulfill({ status: 503, json: { msg: 'Temporary service failure' } });
      const body = new URLSearchParams(request.postData() ?? '');
      expect(body.get('username')).toBe(email);
      expect(body.get('password')).toBe(password);
      return route.fulfill({ json: tokenResponse });
    }
    if (path.endsWith('/user')) {
      if (request.method() === 'PUT') expect(request.postDataJSON().password).toBe(password);
      return route.fulfill({ json: user });
    }
    if (path.endsWith('/logout')) return route.fulfill({ status: 204, body: '' });
    if (path.endsWith('/settings'))
      return route.fulfill({ json: { disable_signup: true, autoconfirm: false } });
    throw new Error(`Unexpected Identity path: ${path}`);
  });
  await page.route('**/api/status', async route => {
    const initial = ++state.statusRequests === 1;
    const signedIn = (await route.request().allHeaders()).cookie?.includes('nf_jwt=') ?? false;
    if (initial && options.holdInitialStatus) await initialGate;
    await route.fulfill({
      json: {
        ready: true,
        signedIn,
        invited: signedIn && options.pilot !== false,
      },
    });
  });
  await page.route('**/api/session', () => {
    throw new Error('Authentication tests must never start voice');
  });
  return { state, email, password, releaseInitial };
}

test('invite establishes a server-visible session, survives reload, and supports sign-out/sign-in', async ({
  page,
}) => {
  const service = await identityService(page, { holdInitialStatus: true });
  await page.goto('/#invite_token=local-test-invite');
  await expect(page.getByLabel('Choose a password', { exact: true })).toBeVisible();
  await page.getByLabel('Choose a password', { exact: true }).fill(service.password);
  await page.getByRole('button', { name: 'Set password & continue' }).click();
  await expect(
    page.getByRole('button', { name: 'Begin a conversation', exact: true }),
  ).toBeVisible();
  expect(service.state.logins).toBe(1);
  expect(service.state.verifications).toBe(1);
  const staleResponse = page.waitForResponse(
    async response =>
      new URL(response.url()).pathname === '/api/status' && !(await response.json()).signedIn,
  );
  service.releaseInitial();
  await staleResponse;
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())));
  await expect(
    page.getByRole('button', { name: 'Begin a conversation', exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'Begin a conversation', exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel('Choose a password', { exact: true })).toHaveCount(0);
  await page
    .getByRole('button', { name: /^Sign(ed)? in$/ })
    .first()
    .click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in to talk', exact: true }).click();
  await page.getByLabel('Email', { exact: true }).fill(service.email);
  await page.getByLabel('Password', { exact: true }).fill(service.password);
  await page.getByRole('dialog').getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Begin a conversation', exact: true }),
  ).toBeVisible();
});

test('a reused invitation offers ordinary sign-in without creating another account', async ({
  page,
}) => {
  const service = await identityService(page, { inviteUsed: true });
  await page.goto('/#invite_token=used-test-invite');
  await page.getByLabel('Choose a password', { exact: true }).fill(service.password);
  await page.getByRole('button', { name: 'Set password & continue' }).click();
  await expect(page.getByRole('status')).toContainText('already set a password');
  await page.getByRole('button', { name: 'Sign in instead', exact: true }).click();
  await page.getByLabel('Email', { exact: true }).fill(service.email);
  await page.getByLabel('Password', { exact: true }).fill(service.password);
  await page.getByRole('dialog').getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Begin a conversation', exact: true }),
  ).toBeVisible();
  expect(service.state.verifications).toBe(1);
});

test('a missing pilot role is distinguished from being signed out', async ({ page }) => {
  const service = await identityService(page, { pilot: false });
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in to talk', exact: true }).click();
  await page.getByLabel('Email', { exact: true }).fill(service.email);
  await page.getByLabel('Password', { exact: true }).fill(service.password);
  await page.getByRole('dialog').getByRole('button', { name: 'Sign in', exact: true }).click();
  // Signed in without a place, the call to action says so instead of asking to sign in again.
  await page.getByRole('button', { name: 'View pilot access', exact: true }).click();
  await expect(
    page.getByText('You’re signed in. Your organiser still needs to activate your pilot place.'),
  ).toBeVisible();
  await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Begin a conversation', exact: true })).toHaveCount(
    0,
  );
});

test('if post-invite sign-in fails, retry uses the existing password rather than the consumed invite', async ({
  page,
}) => {
  const service = await identityService(page);
  service.state.failLogin = true;
  await page.goto('/#invite_token=local-test-invite');
  await page.getByLabel('Choose a password', { exact: true }).fill(service.password);
  await page.getByRole('button', { name: 'Set password & continue' }).click();
  await expect(page.getByRole('status')).toContainText('Your password is set');
  await expect(page.getByLabel('Email', { exact: true })).toHaveValue(service.email);
  await expect(page.getByLabel('Choose a password', { exact: true })).toHaveCount(0);
  service.state.failLogin = false;
  await page.getByLabel('Password', { exact: true }).fill(service.password);
  await page.getByRole('dialog').getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Begin a conversation', exact: true }),
  ).toBeVisible();
  expect(service.state.verifications).toBe(1);
});

test('password recovery completes once and leaves a usable signed-in session', async ({ page }) => {
  const service = await identityService(page);
  await page.goto('/#recovery_token=local-test-recovery');
  await expect(
    page.getByRole('heading', { name: 'Reset your password', exact: true }),
  ).toBeVisible();
  await page.getByLabel('Choose a password', { exact: true }).fill(service.password);
  await page.getByRole('button', { name: 'Set password & continue' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Begin a conversation', exact: true }),
  ).toBeVisible();
  expect(service.state.verifications).toBe(1);
  expect(service.state.logins).toBe(1);
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'Begin a conversation', exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel('Choose a password', { exact: true })).toHaveCount(0);
});

test('configuration mismatch preserves signed-in UI and history, then recovers voice access', async ({
  page,
}) => {
  const service = await identityService(page);
  let configured = false;
  await page.route('**/api/status', async route => {
    const signedIn = (await route.request().allHeaders()).cookie?.includes('nf_jwt=') ?? false;
    await route.fulfill({
      json: {
        ready: configured,
        signedIn,
        invited: signedIn,
        voiceBlockReason: configured ? null : 'pilot_configuration_required',
      },
    });
  });
  let historyRequests = 0;
  await page.route('**/api/history', async route => {
    expect((await route.request().allHeaders()).cookie).toContain('nf_jwt=');
    historyRequests++;
    await route.fulfill({
      json: {
        conversations: [
          {
            sessionId: 'saved-one',
            revision: 1,
            language: 'en',
            complete: true,
            createdAt: Date.now(),
            updatedAt: Date.now(),
            expiresAt: Date.now() + 86400000,
            lines: [{ id: 'user-1', role: 'user', message: 'My saved pilot conversation' }],
          },
        ],
      },
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: /^Sign(ed)? in$/ }).click();
  await page.getByLabel('Email', { exact: true }).fill(service.email);
  await page.getByLabel('Password', { exact: true }).fill(service.password);
  await page.getByRole('dialog').getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Sign(ed)? in$/ })).toContainText('Signed in');
  await page.getByRole('button', { name: 'Your conversations', exact: true }).click();
  await page.getByRole('button', { name: /My saved pilot conversation/ }).click();
  await expect(
    page.getByRole('heading', { name: 'My saved pilot conversation', exact: true }),
  ).toBeVisible();
  expect(historyRequests).toBe(1);
  await page.getByRole('button', { name: 'Close dialog' }).click();
  await page.getByRole('button', { name: 'Check pilot access', exact: true }).click();
  await expect(page.getByText(/organiser updates the pilot access settings/)).toBeVisible();
  await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Close dialog' }).click();
  configured = true;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.getByRole('button', { name: 'Begin a conversation', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Before we begin' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeDisabled();
});
