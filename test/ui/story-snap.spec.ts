import { test, expect, type Page } from '@playwright/test';

// The home story snaps to its stages (home.css html.snap-story and .story-anchor, Home.tsx): a stop
// in the middle of a flight settles on the hold before or after it, while the hero, the starting
// points and the foot of the page stay reachable. The snap is the root scroller's, not the orb's:
// without WebGL the orb shows its still and the two-core runner holds 60 fps, which keeps this file
// at about 12 s instead of 45 s (motion.spec.ts sets its own launch flags at file level the same way).
test.use({ launchOptions: { args: ['--disable-webgl'] } });

async function open(page: Page) {
  await page.route('**/api/status', r =>
    r.fulfill({ json: { ready: true, signedIn: false, invited: false, marks: true } }),
  );
  await page.goto('/');
  await expect(page.locator('.conversation-promise .story-step')).toHaveCount(6);
  await expect(page.locator('.conversation-promise .story-anchor')).toHaveCount(6);
  await expect(page.locator('html')).toHaveClass(/\bsnap-story\b/);
  // The bar is kept out of the snapport: the root's scroll padding is the pin's top.
  const [padding, pinTop] = await page.evaluate(() => [
    getComputedStyle(document.documentElement).scrollPaddingTop,
    getComputedStyle(document.querySelector('.story-pin')!).top,
  ]);
  expect(padding).toBe(pinTop);
}

// The story's geometry as Home.tsx measures it: where the layer pins, one step's scroll, the steps.
function geometry(page: Page) {
  return page.evaluate(() => {
    const section = document.querySelector<HTMLElement>('.conversation-promise')!;
    const pin = section.querySelector<HTMLElement>('.story-pin')!;
    const steps = section.querySelectorAll('.story-step').length;
    const pinTop = parseFloat(getComputedStyle(pin).top) || 0;
    const box = section.getBoundingClientRect();
    const panels = document.querySelector('.home-panels')!.getBoundingClientRect();
    return {
      start: box.top + scrollY - pinTop,
      unit: (box.height - pin.offsetHeight) / steps,
      steps,
      pinTop,
      panelsTop: panels.top + scrollY,
      panelsBottom: panels.bottom + scrollY,
      view: innerHeight,
      max: document.documentElement.scrollHeight - innerHeight,
    };
  });
}

// Where the page comes to rest: scrollY once it has read the same three times running. Chromium
// moves a programmatic scroll to its snap position at once; the poll covers an animated correction.
async function settled(page: Page) {
  let last = -1,
    same = 0;
  await expect
    .poll(
      async () => {
        const now = await page.evaluate(() => scrollY);
        same = now === last ? same + 1 : 0;
        last = now;
        return same >= 2;
      },
      { timeout: 6000, intervals: [100, 100, 100, 150, 200, 300] },
    )
    .toBe(true);
  return last;
}

async function restAfter(page: Page, y: number) {
  await page.evaluate(y => window.scrollTo({ top: y, behavior: 'auto' }), y);
  return settled(page);
}

// The hold (step) whose centre is within 2 px of y, or -1.
const nearHold = (y: number, g: { start: number; unit: number; steps: number }) => {
  for (let k = 0; k < g.steps; k++) if (Math.abs(y - (g.start + (k + 0.5) * g.unit)) <= 2) return k;
  return -1;
};

// The steps' lit words, as 1, 0 or the fraction in between.
const litSteps = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.story-step')].map(s => {
      const o = +s.style.opacity;
      return o > 0.99 ? 1 : o < 0.01 ? 0 : o;
    }),
  );

for (const [name, viewport, mobile] of [
  ['desktop', { width: 1440, height: 900 }, false],
  ['phone', { width: 390, height: 844 }, true],
] as const) {
  test(`${name}: the story rests on a hold, the hero, the panels and the foot stay reachable`, async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport, hasTouch: mobile, isMobile: mobile });
    const page = await context.newPage();
    await open(page);
    const g = await geometry(page);
    // A stop in the middle of each flight (p = k.0) settles on the hold before or after it, and
    // that hold's words are the only ones lit.
    for (const k of [1, 2, 3, 4, 5]) {
      const rest = await restAfter(page, g.start + k * g.unit);
      const hold = nearHold(rest, g);
      expect(hold === k - 1 || hold === k, `p=${k}.0 rested at ${rest}`).toBe(true);
      const lit = await litSteps(page);
      expect(lit).toEqual(lit.map((_, i) => (i === hold ? 1 : 0)));
    }
    // A stop a tenth into a flight settles on the nearer hold.
    expect(nearHold(await restAfter(page, g.start + 2.1 * g.unit), g)).toBe(2);
    expect(nearHold(await restAfter(page, g.start + 2.9 * g.unit), g)).toBe(2);
    // The hero holds the top of the page; the opening flight never rests half way. The rest is
    // exactly the top: the snap area there is a box the scroll loop never lifts (home.css
    // .hero-anchor), so no re-snap chases the lifted hero down the page.
    expect(await restAfter(page, 300)).toBe(0);
    if (!mobile) {
      // An animated return from the first hold (a key, a smooth scroll) rests at the top too, with
      // the hero in its place rather than held where its lifted box stood.
      for (const back of ['key', 'smooth'] as const) {
        await restAfter(page, g.start + 0.5 * g.unit);
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        if (back === 'key') await page.keyboard.press('ArrowUp');
        else await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
        expect(await settled(page), `${back} rested off the top`).toBe(0);
        expect(
          await page.locator('.studio-hero').evaluate(e => getComputedStyle(e).transform),
        ).toBe('none');
      }
    }
    // The starting points rest at their top. Where they are taller than the view under the bar (a
    // phone, where the cards stack) the page scrolls freely inside them down to their foot, where
    // the privacy key is whole; where they fit that view (a desktop, the cards in one row) the key
    // is whole at their top.
    const panelsTop = g.panelsTop - g.pinTop;
    expect(Math.abs((await restAfter(page, panelsTop)) - panelsTop)).toBeLessThanOrEqual(2);
    if (g.panelsBottom - g.panelsTop > g.view - g.pinTop) {
      expect(
        Math.abs((await restAfter(page, panelsTop + 100)) - (panelsTop + 100)),
      ).toBeLessThanOrEqual(2);
      const foot = g.panelsBottom - g.view;
      expect(Math.abs((await restAfter(page, foot)) - foot)).toBeLessThanOrEqual(2);
    }
    const privacy = await page.locator('.quiet-note button').boundingBox();
    expect(privacy!.y).toBeGreaterThanOrEqual(0);
    expect(privacy!.y + privacy!.height).toBeLessThanOrEqual(g.view);
    // The foot of the page, with the footer, is reachable.
    expect(Math.abs((await restAfter(page, g.max)) - g.max)).toBeLessThanOrEqual(2);
    if (mobile) {
      // A slow drag of half a step from a hold, held and released without a flick, goes back to the
      // nearest hold instead of resting between two.
      await restAfter(page, g.start + 2.5 * g.unit);
      const cdp = await context.newCDPSession(page);
      const x = viewport.width / 2,
        from = viewport.height * 0.8,
        moves = 12,
        by = g.unit / 2;
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x, y: from }],
      });
      for (let i = 1; i <= moves; i++) {
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x, y: from - (by * i) / moves }],
        });
        await page.waitForTimeout(30);
      }
      await page.waitForTimeout(250);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      const rest = await settled(page);
      const hold = nearHold(rest, g);
      expect(hold === 2 || hold === 3, `the drag rested at ${rest}`).toBe(true);
    }
    // Choosing a starting point still brings its line into view (the smooth scrollBy in Home.tsx).
    await restAfter(page, panelsTop);
    await page.locator('.prompt-card').first().click();
    const starter = page.locator('.starter');
    await expect(starter).toBeVisible();
    await expect
      .poll(async () => {
        const box = await starter.boundingBox();
        return box ? box.y + box.height <= g.view - 8 : false;
      })
      .toBe(true);
    // Leaving the page lands the next screen at its top. The snap goes with the page in the same
    // commit (Home.tsx, a layout effect), before App.tsx scrolls the new screen to 0: taken off
    // later, the root was still a mandatory snap container whose one remaining area was the
    // footer, and the film page opened at its foot on a phone.
    await restAfter(page, 0);
    await page.locator('.studio-hero .preview-link').click();
    await page.waitForTimeout(500);
    await expect(page.locator('html')).not.toHaveClass(/\bsnap-story\b/);
    expect(await page.evaluate(() => scrollY)).toBe(0);
    await context.close();
  });
}

test('desktop: the first tab stop after the start key is in view', async ({ page }) => {
  // The story's steps sit inside the sticky pin, below the fold while the page rests on the hero.
  // With the page snapped to the hero a focus scroll into them would be snapped back, so they hold
  // no keys (the close offers no key to the example; the hero and the end band do) and the next
  // stop after the start key is one the reader can see.
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  await expect(page.locator('.story-close')).toHaveClass(/\bis-gone\b/);
  await page.locator('.studio-hero .start-button').focus();
  await page.keyboard.press('Tab');
  const stop = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement;
    const box = el.getBoundingClientRect();
    return {
      className: el.className,
      top: box.top,
      bottom: box.bottom,
      inView: box.top >= 0 && box.bottom <= innerHeight,
    };
  });
  expect(stop.className).not.toContain('text-button');
  expect(stop.inView, `focus landed on ${stop.className} at ${stop.top}..${stop.bottom}`).toBe(
    true,
  );
});

test('reduced motion: a stop between stages still settles on a stage, shown at once', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  const g = await geometry(page);
  const rest = await restAfter(page, g.start + 3 * g.unit);
  const hold = nearHold(rest, g);
  expect(hold === 2 || hold === 3, `p=3.0 rested at ${rest}`).toBe(true);
  // Without flights the forms and their words appear at once: exactly one step lit.
  const lit = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.story-step')].map(s => s.style.opacity),
  );
  expect(lit).toEqual(lit.map((_, i) => (i === hold ? '1' : '0')));
});

test('tablet: the starting points rest at their top and show the privacy key at their foot', async ({
  browser,
}) => {
  // A taller view than the phone's, where the starting points may fit in about one view: the page
  // still rests at their top, and at the deepest rest inside them the privacy key is whole.
  const context = await browser.newContext({
    viewport: { width: 820, height: 1180 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  await open(page);
  const g = await geometry(page);
  const panelsTop = g.panelsTop - g.pinTop;
  expect(Math.abs((await restAfter(page, panelsTop)) - panelsTop)).toBeLessThanOrEqual(2);
  const deepest = Math.max(panelsTop, g.panelsBottom - g.view);
  expect(Math.abs((await restAfter(page, deepest)) - deepest)).toBeLessThanOrEqual(2);
  const privacy = await page.locator('.quiet-note button').boundingBox();
  expect(privacy!.y).toBeGreaterThanOrEqual(0);
  expect(privacy!.y + privacy!.height).toBeLessThanOrEqual(g.view);
  await context.close();
});
