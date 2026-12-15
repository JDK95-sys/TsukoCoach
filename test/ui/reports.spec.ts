import { test, expect } from '@playwright/test';

// Operators (the "admin" Identity role) read reports under Your access. Only HTTP is simulated.
test('operators can read reports, with the saved conversation folded away', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/status', route =>
    route.fulfill({
      json: {
        ready: true,
        signedIn: true,
        invited: true,
        admin: true,
        availability: { callsLeft: null, blockedReason: null },
      },
    }),
  );
  const reportedAt = Date.UTC(2026, 9, 11, 9, 30);
  await page.route('**/api/reports', route =>
    route.fulfill({
      json: {
        reports: [
          {
            sessionId: 'b1e61e74-1bf7-4f48-b36a-b48bb2ae0f4e',
            reason: 'harmful',
            detail: 'It mocked my colleague.',
            reportedAt,
            startedAt: reportedAt - 900_000,
            conversation: [
              { role: 'user', message: 'A fictional plan for our support team' },
              { role: 'agent', message: 'Who reads the replies before they go out?' },
            ],
          },
          {
            sessionId: 'c2f72f85-2c08-4a59-a47b-c59cc3bf1a5f',
            reason: 'not_working',
            reportedAt: reportedAt - 3_600_000,
            startedAt: reportedAt - 4_000_000,
            conversation: null,
          },
        ],
      },
    }),
  );
  await page.goto('/');
  await page.getByRole('button', { name: /^Sign(ed)? in$/ }).click();
  await page.getByRole('button', { name: 'Reports', exact: true }).click();
  const dialog = page.locator('dialog[open]');
  await expect(
    dialog.getByText('2 reports from the last 14 days, newest first, in Brussels time.', {
      exact: false,
    }),
  ).toBeVisible();
  await expect(dialog.getByText('Harmful or offensive')).toBeVisible();
  await expect(dialog.getByText('“It mocked my colleague.”')).toBeVisible();
  await expect(dialog.getByText('Didn’t work properly')).toBeVisible();
  await expect(
    dialog.getByText('The conversation wasn’t saved, or its owner deleted it.'),
  ).toBeVisible();
  await expect(dialog.getByText('Who reads the replies before they go out?')).toBeHidden();
  await dialog.getByText('Saved conversation · 2 lines').click();
  await expect(dialog.getByText('Who reads the replies before they go out?')).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('reports-phone.png') });
});

test('people without the admin role see no Reports button', async ({ page }) => {
  await page.route('**/api/status', route =>
    route.fulfill({
      json: {
        ready: true,
        signedIn: true,
        invited: true,
        admin: false,
        availability: { callsLeft: null, blockedReason: null },
      },
    }),
  );
  await page.route('**/api/reports', () => {
    throw new Error('Only operators load reports');
  });
  await page.goto('/');
  await page.getByRole('button', { name: /^Sign(ed)? in$/ }).click();
  await expect(
    page.getByRole('button', { name: 'Check voice connection', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reports', exact: true })).toHaveCount(0);
});
