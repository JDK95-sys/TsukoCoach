import { test, expect } from '@playwright/test';
test.use({ launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } });
test.beforeEach(async ({ page }) => {
  await page.route('**/api/session', () => {
    throw new Error('Preview tried to start a paid voice session');
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/status', r =>
    r.fulfill({ json: { ready: true, signedIn: false, invited: false } }),
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Watch an example' }).first().click();
});
test('small phones, landscape and desktop keep the sandbox usable', async ({ page }) => {
  test.setTimeout(40000);
  await page.getByRole('button', { name: 'Explore the interface', exact: true }).click();
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [844, 390],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => scrollTo(0, 0));
    await page.waitForTimeout(800);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    const box = await page.locator('.session-controls').boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    if (height > 600) {
      expect(box!.y + box!.height).toBeLessThanOrEqual(height);
      expect(box!.y).toBeGreaterThan(0);
    } else
      expect(
        await page.locator('.session-controls').evaluate(e => getComputedStyle(e).position),
      ).toBe('static');
    await page.screenshot({ path: test.info().outputPath(`preview-audit-${width}.png`) });
    await page.getByRole('switch', { name: 'Sharp mode' }).scrollIntoViewIfNeeded();
    await page.getByRole('switch', { name: 'Sharp mode' }).click();
    await page.screenshot({ path: test.info().outputPath(`preview-audit-${width}-lower.png`) });
    await page.getByRole('switch', { name: 'Sharp mode' }).click();
  }
});
test('changing preview screens resets scroll and controls stay inside the viewport', async ({
  page,
}) => {
  // Each screen change runs a view transition, which with software WebGL can take most of a second.
  // Wait for it to finish before measuring or clicking again.
  const settled = () => page.waitForFunction(() => !document.documentElement.dataset.transition);
  await settled();
  await page.getByRole('button', { name: 'Explore the interface', exact: true }).click();
  await settled();
  const controls = page.locator('.session-controls');
  await expect(controls).toBeVisible();
  expect(await page.evaluate(() => scrollY)).toBe(0);
  const first = await controls.boundingBox();
  expect(first!.y + first!.height).toBeLessThanOrEqual(844);
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  const after = await controls.boundingBox();
  expect(Math.abs(after!.y - first!.y)).toBeLessThan(2);
  await page.getByRole('button', { name: 'Watch an example', exact: true }).click();
  await settled();
  await expect(
    page.getByRole('button', { name: 'Explore the interface', exact: true }),
  ).toBeVisible();
  expect(await page.evaluate(() => scrollY)).toBe(0);
});
test('leaving the sandbox resets mute and sharp settings', async ({ page }) => {
  await page.getByRole('button', { name: 'Explore the interface', exact: true }).click();
  await page.getByRole('button', { name: 'Mute', exact: true }).click();
  await page.getByRole('switch', { name: 'Sharp mode' }).click();
  await page.getByRole('button', { name: 'Tsuko home' }).click();
  await page.getByRole('button', { name: 'Watch an example' }).first().click();
  await page.getByRole('button', { name: 'Explore the interface', exact: true }).click();
  await expect(page.getByRole('switch', { name: 'Sharp mode' })).not.toBeChecked();
  await expect(page.getByRole('button', { name: 'Mute', exact: true })).toBeVisible();
});
test('opening a dialog pauses the narrated film', async ({ page }) => {
  await page.getByRole('button', { name: 'Play with sound', exact: true }).click();
  await page.waitForFunction(
    () => document.querySelector<HTMLVideoElement>('video')!.currentTime > 0.5,
  );
  await page.getByRole('button', { name: /^Sign(ed)? in$/ }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await page.locator('video').evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
  await page.getByRole('button', { name: 'Close dialog' }).click();
  expect(await page.locator('video').evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
});
test('a failed film load can be retried and replay works after the end', async ({ page }) => {
  let fail = true;
  await page.route('**/media/tsuko-voice-film-web-v8.*', r => (fail ? r.abort() : r.continue()));
  await page.getByRole('button', { name: 'Play with sound', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Try again with sound', exact: true }),
  ).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Try again with sound', exact: true }).click();
  await page.waitForFunction(
    () => document.querySelector<HTMLVideoElement>('video')!.currentTime > 0.3,
  );
  await page.locator('video').evaluate((v: HTMLVideoElement) => {
    v.currentTime = v.duration - 0.15;
  });
  await expect(
    page.getByRole('button', { name: 'Play again with sound', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Play again with sound', exact: true }).click();
  await page.waitForFunction(() => {
    const v = document.querySelector<HTMLVideoElement>('video')!;
    return !v.paused && v.currentTime > 0.1 && v.currentTime < 5;
  });
});
test('dialogs pause the scripted timeline without resetting its chapter', async ({ page }) => {
  await page.getByRole('button', { name: 'Explore the interface', exact: true }).click();
  await page.getByRole('button', { name: 'The pushback', exact: true }).click();
  await page.getByRole('button', { name: /^Sign(ed)? in$/ }).click();
  const before = await page.locator('.sequence-stage').textContent();
  await page.waitForTimeout(1200);
  expect(await page.locator('.sequence-stage').textContent()).toBe(before);
  await page.getByRole('button', { name: 'Close dialog' }).click();
  await expect(
    page.getByRole('button', { name: 'Play the scripted example', exact: true }),
  ).toBeVisible();
});
test('unavailable live voice opens an explanation instead of a dead preview button', async ({
  page,
}) => {
  await page.route('**/api/status', r =>
    r.fulfill({ json: { ready: false, signedIn: false, invited: false } }),
  );
  await page.reload();
  await page.getByRole('button', { name: 'Watch an example' }).first().click();
  await page.getByRole('button', { name: 'Try a conversation', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('Voice is being prepared');
  await page.getByRole('button', { name: 'Close dialog' }).click();
  await expect(page.getByRole('button', { name: 'Play with sound', exact: true })).toBeVisible();
});
