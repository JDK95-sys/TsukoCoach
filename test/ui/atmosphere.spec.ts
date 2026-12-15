import { test, expect } from '@playwright/test';
import { writeFileSync } from 'node:fs';

test.use({ launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } });
test('the background light covers the viewport after scrolling; clocks keep advancing beyond the former loop', async ({
  page,
}) => {
  test.setTimeout(35000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.route('**/api/status', r =>
    r.fulfill({ json: { ready: true, signedIn: false, invited: false } }),
  );
  const loops: string[] = [],
    errors: string[] = [];
  page.on('request', r => {
    if (/orb-loop|\/api\/session/.test(r.url())) loops.push(r.url());
  });
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
    (window as any).lightTimes = [];
    const names = new WeakMap<WebGLUniformLocation, string>();
    const get = WebGLRenderingContext.prototype.getUniformLocation,
      set = WebGLRenderingContext.prototype.uniform1f;
    WebGLRenderingContext.prototype.getUniformLocation = function (p, n) {
      const v = get.call(this, p, n);
      if (v) names.set(v, n);
      return v;
    };
    WebGLRenderingContext.prototype.uniform1f = function (p, v) {
      if (
        p &&
        names.get(p) === 'uTime' &&
        this.canvas instanceof HTMLCanvasElement &&
        this.canvas.classList.contains('page-light')
      )
        (window as any).lightTimes.push(v);
      return set.call(this, p, v);
    };
  });
  await page.goto('/');
  await expect(page.locator('.page-light')).toHaveAttribute('data-renderer', 'webgl');
  await expect(page.locator('.living-orb video')).toHaveCount(0);
  await page.waitForTimeout(1800);
  await page.screenshot({ path: test.info().outputPath('continuous-desktop.png') });
  const before = await page.locator('.page-light').screenshot();
  await page.waitForTimeout(8500);
  const after = await page.locator('.page-light').screenshot();
  expect(before.equals(after)).toBe(false);
  const times: number[] = await page.evaluate(() => (window as any).lightTimes);
  expect(times.at(-1)! - times[0]).toBeGreaterThan(8);
  expect(times.every((t, i) => i === 0 || t >= times[i - 1])).toBe(true);
  await page.evaluate(() => scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }));
  await page.waitForTimeout(900);
  const box = await page.locator('.page-light').boundingBox();
  // The atmosphere is a viewport-fixed layer: it stays under the content wherever the page scrolls.
  expect(box!.width).toBe(1440);
  expect(box!.height).toBe(1000);
  expect(box!.y).toBe(0);
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(500);
  expect(await page.locator('.page-light').evaluate(e => getComputedStyle(e).pointerEvents)).toBe(
    'none',
  );
  await page.screenshot({ path: test.info().outputPath('continuous-desktop-lower.png') });
  expect(errors).toEqual([]);
  expect(loops).toEqual([]);
  writeFileSync(
    test.info().outputPath('continuous-motion-check.json'),
    JSON.stringify(
      {
        samples: times.length,
        start: times[0],
        end: times.at(-1),
        monotonic: true,
        loopVideoRequests: loops.length,
        scrolledCanvas: box,
        errors,
      },
      null,
      2,
    ),
  );
});

test('on a phone the background light leaves the controls usable and reduced motion freezes it', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/status', r =>
    r.fulfill({ json: { ready: true, signedIn: false, invited: false } }),
  );
  await page.goto('/');
  await expect(page.locator('.page-light')).toHaveAttribute('data-motion', 'continuous');
  await page.waitForTimeout(1800);
  await page.screenshot({ path: test.info().outputPath('continuous-phone.png') });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('.page-light')).toHaveAttribute('data-motion', 'still');
  const before = await page.locator('.page-light').screenshot();
  await page.waitForTimeout(500);
  expect(before.equals(await page.locator('.page-light').screenshot())).toBe(true);
  await page.getByRole('button', { name: 'Watch an example' }).first().click();
  await expect(page.getByRole('button', { name: 'Play with sound', exact: true })).toBeVisible();
});
