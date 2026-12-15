import { test, expect } from '@playwright/test';

test.use({ launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } });
for (const [name, width, height] of [
  ['phone', 390, 844],
  ['desktop', 1440, 1000],
] as const) {
  test(`${name}: narrated preview plays with sound on tap and stops when leaving`, async ({
    page,
  }) => {
    let calls = 0;
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/api/status', r =>
      r.fulfill({
        json: {
          ready: true,
          signedIn: false,
          invited: false,
        },
      }),
    );
    await page.route('**/api/session', r => {
      calls++;
      return r.fulfill({ status: 500, json: {} });
    });
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        throw new Error('Preview requested microphone');
      };
    });
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await expect(page.locator('.living-orb')).toHaveAttribute('data-renderer', 'webgl');
    await page.waitForFunction(
      () => getComputedStyle(document.querySelector('.living-orb canvas')!).opacity === '1',
    );
    await page.screenshot({
      path: test.info().outputPath(`campaign-home-${name}.png`),
      fullPage: true,
    });
    await page.getByRole('button', { name: 'Watch an example' }).first().click();
    await expect(page.getByText(/A scripted example session with a fictional case/)).toBeVisible();
    expect(await page.locator('.narrated-film').evaluate((v: HTMLVideoElement) => v.paused)).toBe(
      true,
    );
    await page.getByRole('button', { name: 'Play with sound', exact: true }).click();
    await page.waitForFunction(() => {
      const v = document.querySelector<HTMLVideoElement>('.narrated-film');
      return v && !v.paused && !v.muted && v.volume === 1 && v.currentTime > 2;
    });
    expect(
      await page.locator('.narrated-film').evaluate((v: HTMLVideoElement) => v.duration),
    ).toBeGreaterThan(99);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await expect(page.getByRole('status')).toContainText('Sound starts when you tap play.');
    await page.locator('.narrated-film').evaluate((v: HTMLVideoElement) => {
      v.currentTime = 15;
    });
    await page.waitForFunction(
      () => document.querySelector<HTMLVideoElement>('.narrated-film')!.currentTime > 15.2,
    );
    await page.screenshot({
      path: test.info().outputPath(`campaign-film-${name}.png`),
      fullPage: true,
    });
    const player = await page.locator('.narrated-film').elementHandle();
    await page.getByRole('button', { name: 'Explore the interface', exact: true }).click();
    await expect(
      page.getByText('A scripted tour of the interface, with no microphone or live call.', {
        exact: true,
      }),
    ).toBeVisible();
    expect(await player!.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
    await expect(page.locator('.narrated-film')).toHaveCount(0);
    expect(calls).toBe(0);
    expect(errors).toEqual([]);
  });
}
