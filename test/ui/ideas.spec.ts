import { test, expect, type Page } from '@playwright/test';

const ideaId = 'd1f2686f-a090-42af-8174-bcccf01a6b28';
async function signedIn(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/status', route =>
    route.fulfill({ json: { ready: true, signedIn: true, invited: true } }),
  );
}
/** A fake /api/ideas that keeps one account's ideas in memory, as the server would. */
async function ideasApi(page: Page) {
  const ideas: any[] = [];
  await page.route('**/api/ideas', async route => {
    const request = route.request();
    const body = request.postDataJSON();
    if (request.method() === 'POST') {
      const idea = {
        id: ideaId,
        title: body.title.trim(),
        marks: {},
        createdAt: Date.now(),
        updatedAt: Date.now(),
        revision: 1,
      };
      ideas.unshift(idea);
      return route.fulfill({ json: { idea } });
    }
    if (request.method() === 'PATCH') {
      const idea = ideas.find(item => item.id === body.id);
      Object.assign(idea, {
        title: body.title.trim(),
        marks: Object.fromEntries(
          Object.entries(body.marks as Record<string, string>)
            .map(([k, v]) => [k, v.trim()])
            .filter(([, v]) => v),
        ),
        revision: idea.revision + 1,
      });
      return route.fulfill({ json: { idea } });
    }
    if (request.method() === 'DELETE') {
      ideas.splice(
        ideas.findIndex(item => item.id === body.id),
        1,
      );
      return route.fulfill({ json: { deleted: true } });
    }
    return route.fulfill({ json: { ideas } });
  });
  return ideas;
}

test('signed-out visitors are asked to sign in before tracking ideas', async ({ page }) => {
  await page.route('**/api/status', route =>
    route.fulfill({ json: { ready: true, signedIn: false, invited: false } }),
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Your ideas', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('Sign in');
});

test('an idea is added, earns its marks in order, and the orb follows its stage', async ({
  page,
}) => {
  await signedIn(page);
  await ideasApi(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Your ideas', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('earns its marks');
  await dialog.getByLabel('New idea').fill('AI drafts first replies to support email');
  await dialog.getByRole('button', { name: 'Add idea', exact: true }).click();

  const meter = dialog.getByRole('progressbar', { name: 'Marks reached' });
  await expect(meter).toHaveAttribute('aria-valuenow', '0');
  await expect(dialog.locator('.stage-orb.is-large img')).toHaveAttribute('src', /goal-v1/);

  await dialog.getByLabel(/Goal/).fill('Halve the first-reply time for 200 tickets a day');
  await expect(meter).toHaveAttribute('aria-valuenow', '1');
  await expect(dialog.locator('.stage-orb.is-large img')).toHaveAttribute('src', /weak-spot-v1/);
  await dialog.getByRole('button', { name: 'Save idea', exact: true }).click();
  await expect(dialog.getByRole('status').last()).toHaveText('Idea saved.');

  await dialog.getByRole('button', { name: /All ideas/ }).click();
  await expect(dialog.getByRole('button', { name: /AI drafts first replies/ })).toContainText(
    '1 of 4 · Next · Weak spot',
  );
});

test('unsaved marks are not lost by closing the dialog', async ({ page }) => {
  await signedIn(page);
  await ideasApi(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Your ideas', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('New idea').fill('AI summaries of board packs');
  await dialog.getByRole('button', { name: 'Add idea', exact: true }).click();
  await dialog.getByLabel(/Goal/).fill('Directors read the pack in ten minutes');
  await page.getByRole('button', { name: /close/i }).first().click();
  await expect(page.getByText('This idea has unsaved changes.')).toBeVisible();
});
