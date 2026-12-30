import { test, expect, type Page } from '@playwright/test';

// Members mode (TSUKO_ACCESS=members): every confirmed account takes part, with a daily allowance,
// and people can create an account when Identity registration is open. Only HTTP is simulated.
const base = {
  ready: true,
  access: 'members',
  signupOpen: true,
  callsPerPerson: 3,
};
async function members(page: Page, status: Record<string, unknown>) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/status', route => route.fulfill({ json: { ...base, ...status } }));
  await page.route('**/api/session', () => {
    throw new Error('No call should start in these tests');
  });
}

test('members mode drops the pilot wording and lets people create an account', async ({ page }) => {
  await members(page, { signedIn: false, invited: false, availability: null });
  const signups: any[] = [];
  await page.route('**/.netlify/identity/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/signup')) {
      signups.push(route.request().postDataJSON());
      return route.fulfill({
        json: {
          id: 'new-person',
          email: 'new@example.test',
          confirmation_sent_at: new Date().toISOString(),
          app_metadata: {},
          user_metadata: {},
        },
      });
    }
    if (path.endsWith('/settings'))
      return route.fulfill({ json: { disable_signup: false, autoconfirm: false } });
    if (path.endsWith('/user')) return route.fulfill({ status: 401, json: {} });
    throw new Error(`Unexpected Identity path: ${path}`);
  });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Sign in to talk' })).toBeVisible();
  await expect(page.getByText(/pilot/i)).toHaveCount(0);
  await page.getByRole('button', { name: /^Sign(ed)? in$/ }).click();
  await expect(
    page.getByText('Sign in, or create an account with your email address.'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'New to Tsuko? Create an account' }).click();
  await expect(page.getByRole('button', { name: 'Forgot your password?' })).toHaveCount(0);
  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByText(
      'You must be 18 or older, and creating an account means you accept the terms.',
    ),
  ).toBeVisible();
  await expect(dialog.getByRole('link', { name: 'Terms of use' })).toHaveAttribute(
    'href',
    '/terms/',
  );
  await expect(dialog.getByRole('link', { name: 'Privacy policy' })).toHaveAttribute(
    'href',
    '/privacy/',
  );
  await page.getByLabel('Email').fill('new@example.test');
  await page.getByLabel('Choose a password').fill('A-long-fictional-password-7');
  await page.screenshot({ path: test.info().outputPath('members-signup-phone.png') });
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(
    page.getByText(
      'Check your email and open the confirmation link. Then sign in here with your new password.',
    ),
  ).toBeVisible();
  await expect(
    page.getByRole('dialog').getByRole('button', { name: 'Sign in', exact: true }),
  ).toBeVisible();
  expect(signups).toEqual([{ email: 'new@example.test', password: 'A-long-fictional-password-7' }]);
});

test('members mode shows the daily allowance in access, consent and the film', async ({ page }) => {
  await members(page, {
    signedIn: true,
    invited: true,
    availability: { callsLeft: 2, blockedReason: null },
  });
  await page.goto('/');
  await expect(
    page.getByText('2 of 3 conversations left today. Your pace. One idea at a time.'),
  ).toBeVisible();
  await expect(page.getByText(/pilot/i)).toHaveCount(0);
  await page.getByRole('button', { name: /^Sign(ed)? in$/ }).click();
  await expect(page.getByText('You’re signed in.', { exact: true })).toBeVisible();
  await expect(
    page.locator('dialog[open]').getByText('of 3 conversations left today'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).first().click();
  await page.getByRole('button', { name: 'Begin a conversation', exact: true }).click();
  await expect(page.getByText(/Each account can have three conversations a day\./)).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).first().click();
  await page.getByRole('button', { name: 'Watch an example' }).first().click();
  await expect(page.getByText(/Live conversations need an account\./)).toBeVisible();
});

test('the email confirmation link signs the new person in on the website', async ({ page }) => {
  await members(page, {
    signedIn: true,
    invited: true,
    availability: { callsLeft: 2, blockedReason: null },
  });
  const verifications: any[] = [];
  const email = 'new@example.test';
  const user = {
    id: 'new-person',
    email,
    confirmed_at: new Date().toISOString(),
    app_metadata: {},
    user_metadata: {},
  };
  const token = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${Buffer.from(JSON.stringify({ sub: user.id, email, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.test-signature`;
  await page.route('**/.netlify/identity/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/verify')) {
      verifications.push(route.request().postDataJSON());
      return route.fulfill({
        json: {
          access_token: token,
          refresh_token: 'fake-refresh',
          token_type: 'bearer',
          expires_in: 3600,
        },
      });
    }
    if (path.endsWith('/user')) return route.fulfill({ json: user });
    if (path.endsWith('/settings'))
      return route.fulfill({ json: { disable_signup: false, autoconfirm: false } });
    throw new Error(`Unexpected Identity path: ${path}`);
  });
  await page.goto('/#confirmation_token=fake-confirmation-token');
  await expect(
    page.getByRole('button', { name: 'Begin a conversation', exact: true }),
  ).toBeVisible();
  await expect
    .poll(() => verifications)
    .toEqual([{ token: 'fake-confirmation-token', type: 'signup' }]);
  // Identity clears the one-use token from the address once it has redeemed it.
  await expect.poll(() => new URL(page.url()).hash).toBe('');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('self-hosted accounts show daily limits without a payment plan', async ({ page }) => {
  await members(page, {
    signedIn: true,
    invited: true,
    availability: { callsLeft: 2, blockedReason: null },
    // Even an older cached status cannot reopen a retired payment flow.
    billing: true,
    plan: { plan: 'free', callsLeftThisMonth: 0, callsPerMonth: 2 },
  });
  await page.goto('/');
  await expect(page.getByText('Talk through a business idea, out loud.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Plans', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: /^Sign(ed)? in$/ }).click();
  await expect(page.getByRole('dialog').getByText('of 3 conversations left today')).toBeVisible();
  await expect(page.getByRole('button', { name: 'See plans' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Close' }).first().click();
  await page.getByRole('button', { name: 'Begin a conversation', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: /I’m 18 or older/ })).toBeVisible();
  await expect(
    page.getByRole('dialog').getByRole('link', { name: 'privacy policy' }),
  ).toHaveAttribute('href', '/privacy/');
});
