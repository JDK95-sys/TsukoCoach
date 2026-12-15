import { test, expect } from '@playwright/test';
test.use({ launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } });
test('orb renders every supplied display frame and lowers resolution under sustained slow cadence', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/status', r =>
    r.fulfill({ json: { ready: true, signedIn: false, invited: false } }),
  );
  await page.addInitScript(() => {
    let id = 0;
    const callbacks = new Map<number, FrameRequestCallback>();
    window.requestAnimationFrame = callback => {
      callbacks.set(++id, callback);
      return id;
    };
    window.cancelAnimationFrame = handle => {
      callbacks.delete(handle);
    };
    (window as any).stepOrbFrame = (time: number) => {
      const ready = [...callbacks.values()];
      callbacks.clear();
      ready.forEach(callback => callback(time));
    };
    (window as any).draws = 0;
    const draw = WebGLRenderingContext.prototype.drawArrays;
    // The orb draws its body and then its point cloud each frame; count the point pass as the frame.
    WebGLRenderingContext.prototype.drawArrays = function (...args) {
      if (
        args[0] === this.POINTS &&
        this.canvas instanceof HTMLCanvasElement &&
        this.canvas.closest('.living-orb')
      )
        (window as any).draws++;
      return draw.apply(this, args);
    };
  });
  await page.goto('/');
  await expect(page.locator('.living-orb')).toHaveAttribute('data-renderer', 'webgl');
  const result = await page.evaluate(() => {
    let now = performance.now();
    const originalSize = document.querySelector<HTMLCanvasElement>('.living-orb canvas')!.width;
    const start = (window as any).draws;
    for (let i = 0; i < 60; i++) (window as any).stepOrbFrame((now += 1000 / 60));
    const sixtyHz = (window as any).draws - start;
    for (let i = 0; i < 60; i++) (window as any).stepOrbFrame((now += 1000 / 120));
    const oneTwentyHz = (window as any).draws - start - sixtyHz;
    for (let i = 0; i < 100; i++) (window as any).stepOrbFrame((now += 40));
    return {
      sixtyHz,
      oneTwentyHz,
      originalSize,
      adaptedSize: document.querySelector<HTMLCanvasElement>('.living-orb canvas')!.width,
    };
  });
  expect(result.sixtyHz).toBe(60);
  expect(result.oneTwentyHz).toBe(60);
  expect(result.adaptedSize).toBeLessThan(result.originalSize);
  expect(result.adaptedSize).toBeGreaterThanOrEqual(280);
});

test('confirmed convai_write failure gives exact organiser steps without requesting a call', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/status', r =>
    r.fulfill({ json: { ready: true, signedIn: true, invited: true } }),
  );
  await page.route('**/api/voice-check', r =>
    r.fulfill({
      json: {
        connectionReady: false,
        voiceCallStarted: false,
        checks: [
          { check: 'agent_read', ok: true, httpStatus: 200 },
          {
            check: 'signed_url_basic',
            ok: false,
            httpStatus: 401,
            category: 'voice_permission_denied',
            requiredPermission: 'convai_write',
          },
        ],
      },
    }),
  );
  let calls = 0;
  await page.route('**/api/session', r => {
    calls++;
    return r.fulfill({ status: 500, json: {} });
  });
  await page.goto('/');
  await page.getByRole('button', { name: /^Sign(ed)? in$/ }).click();
  await page.getByRole('button', { name: /Check voice connection/ }).click();
  await expect(
    page.getByRole('heading', { name: 'Voice needs an organiser check.', exact: true }),
  ).toBeVisible();
  await expect(page.locator('.connection-summary')).toContainText('missing one permission');
  await expect(page.locator('.connection-fix')).toContainText('select Write and save');
  await expect(page.locator('.connection-result')).not.toBeVisible();
  expect(calls).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({
    path: test.info().outputPath('motion-permission-phone.png'),
    fullPage: true,
  });
});
