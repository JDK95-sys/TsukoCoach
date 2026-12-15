import { test, expect } from '@playwright/test';
test.use({ launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } });
test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/status', r =>
    r.fulfill({ json: { ready: true, signedIn: false, invited: false } }),
  );
});
// The orb's light reaches about 1.4 radii past its centre and fades to nothing
// before the canvas edge, so the canvas rectangle itself is never visible.
test('the orb canvas border is fully transparent and its centre is opaque', async ({ page }) => {
  await page.addInitScript(() => {
    const draw = WebGLRenderingContext.prototype.drawArrays;
    WebGLRenderingContext.prototype.drawArrays = function (...args) {
      draw.apply(this, args);
      if (!(this.canvas instanceof HTMLCanvasElement) || !this.canvas.closest('.living-orb'))
        return;
      const outside: number[][] = [];
      for (const [x, y] of [
        [0.02, 0.5],
        [0.98, 0.5],
        [0.5, 0.02],
        [0.5, 0.99],
        [0.02, 0.02],
        [0.98, 0.02],
        [0.02, 0.98],
        [0.98, 0.98],
      ]) {
        const pixel = new Uint8Array(4);
        this.readPixels(
          Math.floor(this.drawingBufferWidth * x),
          Math.floor(this.drawingBufferHeight * y),
          1,
          1,
          this.RGBA,
          this.UNSIGNED_BYTE,
          pixel,
        );
        outside.push(Array.from(pixel));
      }
      const center = new Uint8Array(4);
      this.readPixels(
        Math.floor(this.drawingBufferWidth * 0.5),
        Math.floor(this.drawingBufferHeight * 0.558),
        1,
        1,
        this.RGBA,
        this.UNSIGNED_BYTE,
        center,
      );
      (window as any).glassPixels = { outside, center: Array.from(center) };
    };
  });
  await page.goto('/');
  await expect(page.locator('.living-orb')).toHaveAttribute('data-renderer', 'webgl');
  await page.waitForFunction(() => (window as any).glassPixels?.center[3] === 255);
  const pixels = await page.evaluate(() => (window as any).glassPixels);
  expect(pixels.outside).toEqual(Array(8).fill([0, 0, 0, 0]));
  expect(await page.locator('.orb-fallback').evaluate(e => getComputedStyle(e).display)).toBe(
    'none',
  );
  await page.screenshot({ path: test.info().outputPath('glass-boundary-phone.png') });
});
test('fallback artwork has a geometric glass-only clip even without CSS masks', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: any,
      ...args: any[]
    ) {
      return type === 'webgl' ? null : get.call(this, type, ...args);
    } as typeof get;
  });
  await page.goto('/');
  await expect(page.locator('.living-orb')).toHaveAttribute('data-renderer', 'css');
  const clip = await page.locator('.orb-fallback').evaluate(e => getComputedStyle(e).clipPath);
  expect(clip).toBe('circle(36.7% at 50% 44.2%)');
  await page.waitForFunction(
    () =>
      getComputedStyle(document.querySelector('.hero-actions')!).opacity === '1' &&
      (document.querySelector('.orb-fallback') as HTMLImageElement).complete,
  );
  await page.screenshot({ path: test.info().outputPath('glass-boundary-fallback-phone.png') });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
