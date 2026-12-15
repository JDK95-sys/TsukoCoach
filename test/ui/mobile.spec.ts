import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  // Interface tests do not authenticate a real user or request paid voice.
  await page.route('**/api/status', route =>
    route.fulfill({
      json: {
        ready: false,
        signedIn: false,
        invited: false,
      },
    }),
  );
});
for (const [name, width, height] of [
  ['phone', 390, 844],
  ['small-phone', 320, 740],
  ['tablet', 820, 1180],
  ['desktop', 1440, 1000],
] as const) {
  test(`${name}: readable page, no horizontal overflow, preview and install instructions`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('/');
    await expect(
      page.getByRole('heading', { name: 'Bring ambition. Expect pushback.' }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.getByRole('button', { name: 'Watch an example' }).first().click();
    await page.getByRole('button', { name: 'Explore the interface', exact: true }).click();
    await expect(
      page.getByText('A scripted tour of the interface, with no microphone or live call.'),
    ).toBeVisible();
    await page.getByRole('switch', { name: 'Sharp mode' }).click();
    await expect(page.getByText(/promoted a chatbot/)).toBeVisible();
    await page.getByRole('button', { name: 'Mute', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Unmute', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Back to the studio', exact: true }).click();
    await page.getByRole('button', { name: 'Add to Home Screen', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByText('Keep “Open as Web App” on.')).toBeVisible();
    await page.getByRole('button', { name: 'Close dialog' }).click();
    expect(errors).toEqual([]);
    await page.screenshot({ path: `test-results/tsuko-${name}.png`, fullPage: true });
  });
}
test('no configured voice: no microphone request or token request from preview', async ({
  page,
}) => {
  let tokens = 0;
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        getUserMedia: () => {
          throw new Error('Preview requested the microphone');
        },
      },
    });
  });
  await page.route('**/api/session', route => {
    tokens++;
    return route.fulfill({ status: 503, json: { error: 'pilot_preparing' } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Watch an example' }).first().click();
  await page.getByRole('button', { name: 'Explore the interface', exact: true }).click();
  await page.getByRole('switch', { name: 'Sharp mode' }).click();
  await page.getByRole('button', { name: 'Back to the studio', exact: true }).click();
  expect(tokens).toBe(0);
});
test('ready voice still requires explicit consent; microphone denial never requests a token', async ({
  page,
}) => {
  await page.route('**/api/status', route =>
    route.fulfill({
      json: {
        ready: true,
        signedIn: true,
        invited: true,
      },
    }),
  );
  let tokens = 0;
  await page.route('**/api/session', route => {
    tokens++;
    return route.fulfill({ status: 500, json: {} });
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        getUserMedia: async () => {
          throw new DOMException('Denied', 'NotAllowedError');
        },
      },
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Begin a conversation', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: /Save my text transcript/ })).not.toBeChecked();
  await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeDisabled();
  await page.getByRole('checkbox', { name: /I’m 18 or older/ }).check();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Microphone access is needed');
  expect(tokens).toBe(0);
});
test('mobile history reads safely, downloads and deletes only after confirmation', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/status', route =>
    route.fulfill({
      json: {
        ready: false,
        signedIn: true,
        invited: true,
      },
    }),
  );
  const id = 'd1f2686f-a090-42af-8174-bcccf01a6b28';
  let deleted = false;
  await page.route('**/api/history', route => {
    if (route.request().method() === 'DELETE') {
      expect(route.request().postDataJSON()).toEqual({ sessionId: id });
      deleted = true;
      return route.fulfill({ json: { deleted: true } });
    }
    return route.fulfill({
      json: {
        conversations: [
          {
            sessionId: id,
            revision: 1,
            language: 'en',
            complete: false,
            createdAt: 1791028800000,
            updatedAt: 1791028860000,
            expiresAt: 1792238400000,
            lines: [
              { id: 'user:1', role: 'user', message: 'Could AI draft my fictional proposals?' },
              {
                id: 'agent:2',
                role: 'agent',
                message:
                  '<img src=x onerror="alert(1)"> Start with one public example and a human reviewer.',
              },
            ],
          },
        ],
      },
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Your conversations', exact: true }).last().click();
  await page.getByRole('button', { name: /Could AI draft/ }).click();
  await expect(page.getByText('Partial transcript', { exact: false }).last()).toBeVisible();
  await expect(page.getByRole('dialog').locator('img')).toHaveCount(0);
  await expect(page.getByText(/<img src=x/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download text', exact: true }).click();
  expect((await download).suggestedFilename()).toBe('Tsuko-Conversations.txt');
  await page.screenshot({ path: 'test-results/tsuko-history-phone.png', fullPage: true });
  await page.getByRole('button', { name: 'Delete conversation', exact: true }).click();
  expect(deleted).toBe(false);
  await page.getByRole('button', { name: 'Keep it', exact: true }).click();
  expect(deleted).toBe(false);
  await page.getByRole('button', { name: 'Delete conversation', exact: true }).click();
  await page.getByRole('button', { name: 'Yes, delete', exact: true }).click();
  await expect(page.getByText(/No saved conversations yet/)).toBeVisible();
  expect(deleted).toBe(true);
});
test('anonymous history opens sign-in and never fetches another account’s records', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let reads = 0;
  await page.route('**/api/history', route => {
    reads++;
    return route.fulfill({ status: 401, json: {} });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Your conversations', exact: true }).last().click();
  await expect(page.getByRole('dialog')).toContainText('Sign in');
  expect(reads).toBe(0);
});
test('history deletion failures retain the visible conversation and report the problem', async ({
  page,
}) => {
  await page.route('**/api/status', route =>
    route.fulfill({
      json: {
        ready: false,
        signedIn: true,
        invited: true,
      },
    }),
  );
  await page.route('**/api/history', route =>
    route.request().method() === 'DELETE'
      ? route.fulfill({ status: 503, json: { error: 'unavailable' } })
      : route.fulfill({
          json: {
            conversations: [
              {
                sessionId: 'd1f2686f-a090-42af-8174-bcccf01a6b28',
                language: 'en',
                complete: true,
                createdAt: Date.now(),
                expiresAt: Date.now() + 86400000,
                lines: [{ id: 'user:1', role: 'user', message: 'My fictional idea' }],
              },
            ],
          },
        }),
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Your conversations', exact: true }).first().click();
  await page.getByRole('button', { name: 'Delete all conversations', exact: true }).click();
  await page.getByRole('button', { name: 'Yes, delete all', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Deletion couldn’t be confirmed');
  await expect(page.getByRole('button', { name: /My fictional idea/ })).toBeVisible();
});
