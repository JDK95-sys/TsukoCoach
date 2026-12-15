import { test, expect } from '@playwright/test';
import { writeFileSync } from 'node:fs';

test.use({ launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } });
test.beforeEach(async ({ page }) => {
  await page.route('**/api/status', route =>
    route.fulfill({
      json: {
        ready: true,
        signedIn: true,
        invited: true,
      },
    }),
  );
});

test('the scripted example advances through a conversation and can pause without contacting voice', async ({
  page,
}) => {
  let requests = 0;
  await page.route('**/api/session', r => {
    requests++;
    return r.fulfill({ status: 500, json: {} });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Watch an example' }).first().click();
  await page.getByRole('button', { name: 'Explore the interface', exact: true }).click();
  await expect(
    page.getByText('A scripted tour of the interface, with no microphone or live call.', {
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'The pushback', exact: true }).click();
  await expect(page.locator('.living-orb')).toHaveAttribute('data-state', 'speaking');
  await page.getByRole('button', { name: 'Pause the scripted example', exact: true }).click();
  await expect(page.locator('.living-orb')).toHaveAttribute('data-state', 'speaking');
  const paused = await page.locator('.sequence-stage').textContent();
  await page.waitForTimeout(350);
  expect(await page.locator('.sequence-stage').textContent()).toBe(paused);
  await page.getByRole('button', { name: 'The test', exact: true }).click();
  await expect(page.locator('.sequence-words')).toContainText(
    'And how would I know that’s actually better?',
  );
  await expect(page.locator('.living-orb')).toHaveAttribute('data-state', 'listening');
  expect(requests).toBe(0);
});

test('the shader renders changing frames and all preview states work without voice requests', async ({
  page,
}) => {
  let paidRequests = 0,
    microphoneRequests = 0;
  await page.exposeFunction('unexpectedMic', () => {
    microphoneRequests++;
  });
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      (window as any).unexpectedMic();
      throw new Error('Preview accessed microphone');
    };
  });
  await page.route('**/api/session', route => {
    paidRequests++;
    return route.fulfill({ status: 500, json: {} });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const orb = page.locator('.living-orb');
  await expect(orb).toHaveAttribute('data-renderer', 'webgl');
  await page.waitForFunction(
    () =>
      getComputedStyle(document.querySelector('.hero-actions')!).opacity === '1' &&
      getComputedStyle(document.querySelector('.living-orb canvas')!).opacity === '1',
  );
  const start = await page
    .getByRole('button', { name: 'Begin a conversation', exact: true })
    .boundingBox();
  expect(start!.y + start!.height).toBeLessThan(844);
  const before = await page.locator('.living-orb canvas').screenshot();
  await page.waitForTimeout(650); // Sample a second animation frame, not just a CSS class.
  const after = await page.locator('.living-orb canvas').screenshot();
  expect(before.equals(after)).toBe(false);
  await page.getByRole('button', { name: 'Watch an example' }).first().click();
  await page.getByRole('button', { name: 'Explore the interface', exact: true }).click();
  for (const state of ['Idle', 'Listening', 'Thinking', 'Speaking']) {
    await page.getByRole('button', { name: state, exact: true }).click();
    await expect(orb).toHaveAttribute('data-state', state.toLowerCase());
    await expect(page.locator('.presence-label')).toHaveText(
      {
        idle: 'A moment of possibility',
        listening: 'I’m listening',
        thinking: 'Thinking it through',
        speaking: 'Tsuko is speaking',
      }[state.toLowerCase()]!,
    );
  }
  await page.getByRole('button', { name: 'Mute', exact: true }).click();
  await expect(orb).toHaveAttribute('data-state', 'muted');
  expect(paidRequests).toBe(0);
  expect(microphoneRequests).toBe(0);
});

test('reduced motion retains the rendered orb without animation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.locator('.living-orb')).toHaveAttribute('data-renderer', 'webgl');
  await page.waitForFunction(
    () => getComputedStyle(document.querySelector('.living-orb canvas')!).opacity === '1',
  );
  const before = await page.locator('.living-orb canvas').screenshot();
  await page.waitForTimeout(450);
  expect(before.equals(await page.locator('.living-orb canvas').screenshot())).toBe(true);
  expect(
    await page.locator('.orb-surface').evaluate(el => getComputedStyle(el).animationName),
  ).toBe('none');
});

test('devices without WebGL retain the animated fallback and working start button', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: any,
      ...args: any[]
    ) {
      return type === 'webgl' ? null : original.call(this, type, ...args);
    } as typeof original;
  });
  await page.goto('/');
  await expect(page.locator('.living-orb')).toHaveAttribute('data-renderer', 'css');
  await expect(page.locator('.orb-fallback')).toBeVisible();
  await page.getByRole('button', { name: 'Talk to Tsuko', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('Before we begin');
});

test('voice diagnostics stay inside the signed-in app and never start a call', async ({
  page,
  context,
}) => {
  let checks = 0,
    calls = 0;
  await context.addCookies([
    { name: 'nf_jwt', value: 'fictional-local-session', url: 'http://127.0.0.1:8888' },
  ]);
  await page.route('**/api/voice-check', async route => {
    checks++;
    expect((await route.request().allHeaders()).cookie).toContain('nf_jwt=fictional-local-session');
    return route.fulfill({
      json: {
        connectionReady: false,
        voiceCallStarted: false,
        checks: [{ check: 'signed_url_basic', ok: false, httpStatus: 401 }],
      },
    });
  });
  await page.route('**/api/session', route => {
    calls++;
    return route.fulfill({ status: 500, json: {} });
  });
  await page.goto('/');
  await page.getByRole('button', { name: /^Sign(ed)? in$/ }).click();
  await page.getByRole('button', { name: 'Check voice connection', exact: false }).click();
  await page.getByText('Technical details for your organiser', { exact: true }).click();
  await expect(page.locator('.connection-result')).toContainText('signed_url_basic');
  expect(checks).toBe(1);
  expect(calls).toBe(0);
});

test('the voice reaches the orb in three bands, and its waves run outward while speaking and inward while listening', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const names = new WeakMap<WebGLUniformLocation, string>();
    const locate = WebGLRenderingContext.prototype.getUniformLocation;
    WebGLRenderingContext.prototype.getUniformLocation = function (program, name) {
      const location = locate.call(this, program, name);
      if (location) names.set(location, name);
      return location;
    };
    const samples: Record<string, number[]> = { uWave: [], uLow: [], uMid: [], uHigh: [] };
    (window as any).orbBands = samples;
    const uniform = WebGLRenderingContext.prototype.uniform1f;
    WebGLRenderingContext.prototype.uniform1f = function (location, value) {
      const name = location && names.get(location);
      if (name && name in samples) samples[name].push(value);
      return uniform.call(this, location, value);
    };
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Watch an example' }).first().click();
  await page.getByRole('button', { name: 'Explore the interface', exact: true }).click();
  const orb = page.locator('.living-orb');
  await expect(orb).toHaveAttribute('data-renderer', 'webgl');
  async function hear(state: 'Speaking' | 'Listening') {
    await page.getByRole('button', { name: state, exact: true }).click();
    await expect(orb).toHaveAttribute('data-state', state.toLowerCase());
    // Let the state's blend settle before measuring, then hear a few phrases.
    await page.waitForTimeout(1200);
    await page.evaluate(() =>
      Object.values((window as any).orbBands as Record<string, number[]>).forEach(
        list => (list.length = 0),
      ),
    );
    await page.waitForTimeout(3000);
    return page.evaluate(() => {
      const { uWave, uLow, uMid, uHigh } = (window as any).orbBands as Record<string, number[]>;
      // The wave's phase wraps at a full turn; unwrap it to see which way it runs.
      let travel = 0;
      for (let i = 1; i < uWave.length; i++) {
        const step = uWave[i] - uWave[i - 1];
        travel += step - 2 * Math.PI * Math.round(step / (2 * Math.PI));
      }
      const mean = (list: number[]) => list.reduce((sum, value) => sum + value, 0) / list.length;
      return {
        frames: uWave.length,
        travel,
        low: Math.max(...uLow),
        mid: Math.max(...uMid),
        high: Math.max(...uHigh),
        highMean: mean(uHigh),
      };
    });
  }
  const speaking = await hear('Speaking');
  const listening = await hear('Listening');
  writeFileSync(
    test.info().outputPath('orb-bands.json'),
    JSON.stringify({ speaking, listening }, null, 2),
  );
  expect(speaking.frames).toBeGreaterThan(5);
  expect(speaking.travel).toBeGreaterThan(1);
  expect(listening.travel).toBeLessThan(-1);
  for (const heard of [speaking, listening]) {
    expect(heard.low).toBeGreaterThan(0.05);
    expect(heard.mid).toBeGreaterThan(0.05);
  }
  // Sibilance in full speech lights the high band. The quieter voice lights it far less: a single s
  // can still flash it, so compare how much it is lit over the phrases, not its brightest frame.
  expect(speaking.high).toBeGreaterThan(0.2);
  expect(listening.highMean).toBeLessThan(speaking.highMean / 2);
});
