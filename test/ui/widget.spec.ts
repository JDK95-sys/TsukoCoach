import { test, expect, type Page, type WebSocketRoute } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';

test.use({
  launchOptions: {
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
    ],
  },
  permissions: ['microphone'],
});
const sessionId = 'b1e61e74-1bf7-4f48-b36a-b48bb2ae0f4e';
async function prepare(page: Page, save = true, rejectHandshake = false) {
  const csp = readFileSync('netlify.toml', 'utf8').match(/Content-Security-Policy = "([^"]+)"/)![1];
  await page.route('http://127.0.0.1:8888/', async route => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: { ...response.headers(), 'content-security-policy': csp },
    });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  const requests: string[] = [],
    saves: any[] = [],
    reports: string[] = [],
    // Each microphone chunk the widget sends, and whether it is silence (all zero PCM16 samples).
    chunks: { zero: boolean }[] = [];
  let tickets = 0,
    socket: WebSocketRoute | undefined;
  page.on('request', r => requests.push(r.url()));
  await page.route('**/api/status', route =>
    route.fulfill({
      json: {
        ready: true,
        signedIn: true,
        invited: true,
      },
    }),
  );
  await page.route('**/api/session', route => {
    // PATCH: the app reports that the call connected or was abandoned before it did.
    if (route.request().method() === 'PATCH') {
      const body = route.request().postDataJSON();
      reports.push(
        `${body.sessionId === sessionId ? 'this call' : body.sessionId}: ${body.status}`,
      );
      return route.fulfill({ json: { saved: true } });
    }
    tickets++;
    return route.fulfill({
      json: {
        sessionId,
        signedUrl:
          'wss://api.elevenlabs.io/v1/convai/conversation?agent_id=fake&conversation_signature=fake-local-test',
        maxDurationSeconds: 600,
      },
    });
  });
  await page.route('**/api/history', route => {
    if (route.request().method() === 'POST') saves.push(route.request().postDataJSON());
    return route.fulfill({ json: { saved: true, conversations: [] } });
  });
  await page.routeWebSocket('wss://api.elevenlabs.io/**', ws => {
    socket = ws;
    ws.onMessage(raw => {
      const msg = JSON.parse(String(raw));
      if (typeof msg.user_audio_chunk === 'string') {
        chunks.push({
          zero: Buffer.from(msg.user_audio_chunk, 'base64').every(byte => byte === 0),
        });
        return;
      }
      if (msg.type === 'conversation_initiation_client_data') {
        if (rejectHandshake) {
          ws.close({ code: 1008, reason: 'Simulated authorization rejection' });
          return;
        }
        ws.send(
          JSON.stringify({
            type: 'conversation_initiation_metadata',
            conversation_initiation_metadata_event: {
              conversation_id: 'conv_local_widget_test',
              agent_output_audio_format: 'pcm_16000',
              user_input_audio_format: 'pcm_16000',
            },
          }),
        );
      }
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Begin a conversation', exact: true }).click();
  await page.getByRole('checkbox', { name: /I’m 18 or older/ }).check();
  if (save) await page.getByRole('checkbox', { name: /Save my text transcript/ }).check();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Call Tsuko', exact: true })).toBeVisible();
  return {
    requests,
    saves,
    reports,
    chunks,
    get tickets() {
      return tickets;
    },
    get socket() {
      return socket;
    },
  };
}

test('real widget connects, forwards transcripts, saves opt-in text and stops cleanly', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
    // The widget's audio worklets must come from this site, not from blob: or data: URLs.
    (window as any).workletModules = [];
    const addModule = AudioWorklet.prototype.addModule;
    AudioWorklet.prototype.addModule = function (url: string | URL, ...args: any[]) {
      (window as any).workletModules.push(new URL(url, location.href).href);
      return addModule.call(this, url, ...args);
    };
    (window as any).microphoneMuteMessages = [];
    const send = MessagePort.prototype.postMessage;
    MessagePort.prototype.postMessage = function (message: any, ...args: any[]) {
      if (message?.type === 'setMuted')
        (window as any).microphoneMuteMessages.push(message.isMuted);
      return send.call(this, message, ...args);
    };
  });
  const f = await prepare(page);
  expect(f.socket).toBeUndefined();
  expect(
    await page.locator('elevenlabs-convai').evaluate(el => getComputedStyle(el).position),
  ).toBe('relative');
  expect(await page.locator('elevenlabs-convai').getAttribute('agent-id')).toBeNull();
  await page.screenshot({ path: test.info().outputPath('widget-phone-ready.png'), fullPage: true });
  await page.getByRole('button', { name: 'Call Tsuko', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'A different perspective.', exact: true }),
  ).toBeVisible();
  await expect(page.locator('.voice-widget')).toBeHidden();
  // What the agent receives: sound from the fake microphone before the mute (it beeps every half
  // second or so), then, from a few chunks of 32 ms after the click (those already on their way),
  // nothing but silence.
  await expect
    .poll(() => f.chunks.filter(chunk => !chunk.zero).length, { timeout: 5000 })
    .toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Mute', exact: true }).click();
  await expect(page.locator('.living-orb')).toHaveAttribute('data-state', 'muted');
  expect(await page.evaluate(() => (window as any).microphoneMuteMessages.at(-1))).toBe(true);
  const atMute = f.chunks.length;
  await expect.poll(() => f.chunks.length - atMute).toBeGreaterThan(20);
  expect(f.chunks.slice(-20).every(chunk => chunk.zero)).toBe(true);
  await page.getByRole('button', { name: 'Unmute', exact: true }).click();
  expect(await page.evaluate(() => (window as any).microphoneMuteMessages.at(-1))).toBe(false);
  const atUnmute = f.chunks.length;
  await expect
    .poll(() => f.chunks.slice(atUnmute).filter(chunk => !chunk.zero).length, { timeout: 5000 })
    .toBeGreaterThan(0);
  f.socket!.send(
    JSON.stringify({
      type: 'user_transcript',
      user_transcription_event: { user_transcript: 'My fictional AI idea', event_id: 1 },
    }),
  );
  f.socket!.send(
    JSON.stringify({
      type: 'agent_response',
      agent_response_event: { agent_response: 'What would you test first?', event_id: 2 },
    }),
  );
  await expect(page.getByText('What would you test first?', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await page.evaluate(() => localStorage.getItem('elevenlabs_convai_user_id'))).toBeNull();
  // Safari may require resampling; verify its self-hosted worklet under our CSP.
  await page.evaluate(async () => {
    const audio = new AudioContext({ sampleRate: 48000 });
    try {
      await audio.audioWorklet.addModule('/vendor/libsamplerate-2.1.2.worklet.js');
    } finally {
      await audio.close();
    }
  });
  await page.screenshot({
    path: test.info().outputPath('widget-phone-active.png'),
    fullPage: true,
  });
  await page.getByRole('button', { name: 'End conversation', exact: true }).last().click();
  await expect(
    page.getByText('Your text transcript is saved in Your conversations for 14 days.'),
  ).toBeVisible();
  expect(f.saves.at(-1).lines.map((line: any) => line.message)).toEqual([
    'My fictional AI idea',
    'What would you test first?',
  ]);
  expect(f.saves.at(-1).complete).toBe(true);
  await expect(page.locator('elevenlabs-convai')).toHaveCount(0);
  expect(f.tickets).toBe(1);
  // Counted once, when it connected.
  expect(f.reports).toEqual(['this call: started']);
  const modules: string[] = await page.evaluate(() => (window as any).workletModules);
  // Every worklet is a file on this site; the widget's two are among them.
  expect(modules.every(url => new URL(url).origin === new URL(page.url()).origin)).toBe(true);
  expect(modules.map(url => new URL(url).pathname)).toEqual(
    expect.arrayContaining([
      '/vendor/audio-concat-processor-0.18.3.worklet.js',
      '/vendor/raw-audio-processor-0.18.3.worklet.js',
    ]),
  );
  expect(
    f.requests.filter(url => /googleapis|gstatic|fingerprint|unpkg|jsdelivr/.test(url)),
  ).toEqual([]);
  expect(errors).toEqual([]);
});

// Records each exit a screen plays (App.tsx sets data-leaving on the main panel while it does).
const watchExits = (page: Page) =>
  page.addInitScript(() => {
    (window as any).exits = [];
    new MutationObserver(() => {
      const leaving = document.querySelector<HTMLElement>('.main-panel')?.dataset.leaving;
      if (leaving) (window as any).exits.push(leaving);
    }).observe(document, { attributes: true, subtree: true, attributeFilter: ['data-leaving'] });
  });

test('a call that ends exhales in place, and the page after it takes over its line', async ({
  page,
}) => {
  await prepare(page, false);
  const orb = page.locator('.session-center > .living-orb');
  // The room opens without a leftover ignition; connecting lights the orb once.
  await expect(orb.locator('.orb-ignite')).toHaveCount(0);
  await page.getByRole('button', { name: 'Call Tsuko', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'A different perspective.', exact: true }),
  ).toBeAttached();
  await expect(orb.locator('.orb-ignite')).toHaveCount(1);
  const before = await orb.boundingBox();
  await page.getByRole('button', { name: 'End conversation', exact: true }).click();
  await expect(page.locator('.voice-room.is-closing')).toBeAttached();
  await expect(orb).toHaveClass(/is-closing/);
  // The talking room fades around the orb without moving it, until the next page takes over.
  const boxes: { y: number; width: number }[] = [];
  while (await orb.count()) {
    const box = await orb.boundingBox().catch(() => null);
    if (box) boxes.push(box);
    expect(await page.locator('.main-panel').getAttribute('data-leaving')).toBeNull();
    await page.waitForTimeout(60);
  }
  expect(boxes.length).toBeGreaterThan(3);
  for (const box of boxes) {
    expect(Math.abs(box.y - before!.y)).toBeLessThan(0.5);
    expect(Math.abs(box.width - before!.width)).toBeLessThan(0.5);
  }
  await expect(page.locator('.reflection > .horizon.is-handed')).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Keep the useful part. Choose your next move.' }),
  ).toBeVisible();
  // The next call's room opens without this call's ignition.
  await page.getByRole('button', { name: /^Back to the studio/ }).click();
  await page.getByRole('button', { name: 'Begin a conversation', exact: true }).click();
  await page.getByRole('checkbox', { name: /I’m 18 or older/ }).check();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Call Tsuko', exact: true })).toBeVisible();
  await expect(orb.locator('.orb-ignite')).toHaveCount(0);
});

test('with reduced motion, screens change at once and the call ends without the exhale', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await watchExits(page);
  await prepare(page, false);
  // A cancelled room would leave on a beat; with reduced motion the studio is back at once.
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Begin a conversation', exact: true }).click();
  await page.getByRole('checkbox', { name: /I’m 18 or older/ }).check();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('button', { name: 'Call Tsuko', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'A different perspective.', exact: true }),
  ).toBeAttached();
  await page.getByRole('button', { name: 'End conversation', exact: true }).click();
  await expect(page.locator('.reflection > .horizon')).toBeVisible();
  await expect(page.locator('.reflection > .horizon.is-handed')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).exits)).toEqual([]);
});

test('cancel before widget call removes the credential and never opens a socket', async ({
  page,
}) => {
  await watchExits(page);
  const f = await prepare(page, false);
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.locator('elevenlabs-convai')).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Begin a conversation', exact: true }),
  ).toBeVisible();
  // The room left on a beat, moving back the way the person came.
  expect(await page.evaluate(() => (window as any).exits)).toContain('back');
  expect(f.socket).toBeUndefined();
  expect(f.saves).toEqual([]);
  expect(f.tickets).toBe(1);
  // It never connected: its place is given back and nothing is counted.
  await expect.poll(() => f.reports).toEqual(['this call: cancelled']);
});

test('a widget the browser cannot run stops the call before a ticket is asked for', async ({
  page,
}) => {
  let tickets = 0;
  await page.route('**/api/status', route =>
    route.fulfill({ json: { ready: true, signedIn: true, invited: true } }),
  );
  await page.route('**/api/session', route => {
    tickets++;
    return route.abort();
  });
  // A syntax error, as WebKit before iOS 16.4 meets in the widget's regular expressions.
  await page.route('**/vendor/elevenlabs-widget-*.js', route =>
    route.fulfill({ contentType: 'text/javascript', body: 'const pattern = /(?<=a/;' }),
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Begin a conversation', exact: true }).click();
  await page.getByRole('checkbox', { name: /I’m 18 or older/ }).check();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Tsuko’s voice couldn’t load');
  expect(tickets).toBe(0);
});

test('widget disconnect ends the app session without reconnecting or saving when opt-out', async ({
  page,
}) => {
  const f = await prepare(page, false);
  await page.getByRole('button', { name: 'Call Tsuko', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'A different perspective.', exact: true }),
  ).toBeVisible();
  f.socket!.close({ code: 1011, reason: 'Simulated provider failure' });
  await expect(page.getByText('The connection ended. No automatic retry was made.')).toBeVisible();
  await expect(page.locator('elevenlabs-convai')).toHaveCount(0);
  expect(f.tickets).toBe(1);
  expect(f.saves).toEqual([]);
  // It connected before the provider dropped it, so it counts.
  expect(f.reports).toEqual(['this call: started']);
});

test('after a call, a report sends only the session ID, the reason and the trimmed note', async ({
  page,
}) => {
  const f = await prepare(page, false);
  const reports: any[] = [];
  await page.route('**/api/report', route => {
    reports.push(route.request().postDataJSON());
    return route.fulfill({ json: { saved: true } });
  });
  await page.getByRole('button', { name: 'Call Tsuko', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'A different perspective.', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'End conversation', exact: true }).last().click();
  await page.getByText('Something wrong? Report a problem with this conversation.').click();
  const send = page.getByRole('button', { name: 'Send report', exact: true });
  await expect(send).toBeDisabled();
  await page.getByRole('button', { name: 'Harmful or offensive', exact: true }).click();
  await page.getByLabel('Tell us more (optional)').fill('  It mocked a colleague.  ');
  await page.waitForTimeout(500);
  await page.screenshot({ path: test.info().outputPath('report-phone.png'), fullPage: true });
  await send.click();
  await expect(
    page.getByRole('heading', { name: 'Your report is in.', exact: true }),
  ).toBeVisible();
  expect(reports).toEqual([{ sessionId, reason: 'harmful', detail: 'It mocked a colleague.' }]);
  expect(f.tickets).toBe(1);
});

test('rejected widget handshake recovers instead of leaving a stuck connection', async ({
  page,
}) => {
  const f = await prepare(page, false, true);
  await page.getByRole('button', { name: 'Call Tsuko', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('The voice connection was interrupted');
  // The widget's own reason sits under Technical details.
  await expect(page.getByRole('alert').locator('details summary')).toHaveText('Technical details');
  await expect(page.getByRole('alert').locator('details code')).toHaveText(
    'Simulated authorization rejection',
  );
  await expect(page.locator('elevenlabs-convai')).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Begin a conversation', exact: true }),
  ).toBeVisible();
  expect(f.tickets).toBe(1);
  // The handshake never completed: nothing is counted and the place is given back.
  await expect.poll(() => f.reports).toEqual(['this call: cancelled']);
  expect(f.saves).toEqual([]);
});

test('a microphone that fails as the call starts says why under Technical details', async ({
  page,
}) => {
  // The app's own permission request succeeds; the widget's capture, a moment later, fails.
  await page.addInitScript(() => {
    const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    let calls = 0;
    navigator.mediaDevices.getUserMedia = constraints =>
      ++calls === 1
        ? capture(constraints)
        : Promise.reject(new DOMException('Could not start audio source', 'NotReadableError'));
  });
  const f = await prepare(page, false);
  await page.getByRole('button', { name: 'Call Tsuko', exact: true }).click();
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('The voice connection was interrupted');
  await alert.getByText('Technical details', { exact: true }).click();
  await expect(alert.locator('details code')).toHaveText('Could not start audio source');
  await page.screenshot({
    path: test.info().outputPath('call-failed-details.png'),
    fullPage: true,
  });
  await expect.poll(() => f.reports).toEqual(['this call: cancelled']);
});

test('a browser that must resample, as Safari can, still connects with every worklet from this site', async ({
  page,
}) => {
  await page.addInitScript(() => {
    (window as any).workletModules = [];
    const addModule = AudioWorklet.prototype.addModule;
    AudioWorklet.prototype.addModule = function (url: string | URL, ...args: any[]) {
      (window as any).workletModules.push(new URL(url, location.href).href);
      return addModule.call(this, url, ...args);
    };
    // Safari can't always run audio at the agent's sample rate, so the widget resamples both ways.
    const supported = navigator.mediaDevices.getSupportedConstraints.bind(navigator.mediaDevices);
    navigator.mediaDevices.getSupportedConstraints = () => ({ ...supported(), sampleRate: false });
  });
  const f = await prepare(page, false);
  await page.getByRole('button', { name: 'Call Tsuko', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'A different perspective.', exact: true }),
  ).toBeVisible();
  const modules: string[] = await page.evaluate(() => (window as any).workletModules);
  expect(modules.map(url => new URL(url).href.replace(new URL(page.url()).origin, ''))).toEqual(
    expect.arrayContaining([
      '/vendor/libsamplerate-2.1.2.worklet.js',
      '/vendor/raw-audio-processor-0.18.3.worklet.js',
      '/vendor/audio-concat-processor-0.18.3.worklet.js',
    ]),
  );
  expect(modules.every(url => new URL(url).origin === new URL(page.url()).origin)).toBe(true);
  await expect.poll(() => f.reports).toEqual(['this call: started']);
});

test.describe('agent playback drives the sphere', () => {
  for (const renderer of ['webgl', 'css'] as const)
    test(`${renderer}: quiet, loud and silent SDK output changes the real rendering signal`, async ({
      page,
    }) => {
      await page.addInitScript(
        ({ renderer }) => {
          (window as any).orbEnergy = [];
          const originalContext = HTMLCanvasElement.prototype.getContext;
          if (renderer === 'css')
            HTMLCanvasElement.prototype.getContext = function (
              this: HTMLCanvasElement,
              type: any,
              ...args: any[]
            ) {
              return type === 'webgl' ? null : originalContext.call(this, type, ...args);
            } as typeof originalContext;
          const names = new WeakMap<WebGLUniformLocation, string>();
          const location = WebGLRenderingContext.prototype.getUniformLocation;
          WebGLRenderingContext.prototype.getUniformLocation = function (program, name) {
            const result = location.call(this, program, name);
            if (result) names.set(result, name);
            return result;
          };
          const uniform = WebGLRenderingContext.prototype.uniform1f;
          WebGLRenderingContext.prototype.uniform1f = function (location, value) {
            if (location && names.get(location) === 'uEnergy') {
              const samples = (window as any).orbEnergy;
              samples.push({ time: performance.now(), value });
              if (samples.length > 120) samples.shift();
            }
            return uniform.call(this, location, value);
          };
        },
        { renderer },
      );
      const f = await prepare(page, false);
      await page.getByRole('button', { name: 'Call Tsuko', exact: true }).click();
      await expect(page.locator('.living-orb')).toHaveAttribute('data-renderer', renderer);
      // Muting the user's microphone must not mute the agent's visual response.
      await page.getByRole('button', { name: 'Mute', exact: true }).click();
      async function play(amplitude: number, eventId: number) {
        const samples = Buffer.alloc(16000 * 2);
        for (let i = 0; i < 16000; i++) {
          let value = 0;
          for (let harmonic = 1; harmonic <= 20; harmonic++)
            value += Math.sin((2 * Math.PI * 140 * harmonic * i) / 16000) / harmonic;
          samples.writeInt16LE(Math.round((value / 2) * amplitude * 32767), i * 2);
        }
        f.socket!.send(
          JSON.stringify({
            type: 'audio',
            audio_event: { audio_base_64: samples.toString('base64'), event_id: eventId },
          }),
        );
        await expect(page.locator('.living-orb')).toHaveAttribute('data-state', 'speaking');
      }
      const measure = () =>
        page.evaluate(
          renderer =>
            renderer === 'webgl'
              ? Math.max(
                  0,
                  ...(window as any).orbEnergy
                    .filter((x: any) => x.time > performance.now() - 220)
                    .map((x: any) => x.value),
                )
              : (Number(
                  document
                    .querySelector<HTMLElement>('.living-orb')!
                    .style.getPropertyValue('--voice-scale'),
                ) -
                  1) /
                0.038,
          renderer,
        );
      async function playAndMeasure(amplitude: number, eventId: number) {
        await play(amplitude, eventId);
        await page.waitForTimeout(650); // Let actual SDK playback reach the output analyser.
        const level = await measure();
        await page.locator('.living-orb').screenshot({
          path: test
            .info()
            .outputPath(`sphere-${renderer}-${eventId === 10 ? 'quiet' : 'loud'}.png`),
        });
        await page.waitForTimeout(500);
        return level;
      }
      const quiet = await playAndMeasure(0.003, 10);
      const loud = await playAndMeasure(0.3, 11);
      expect(loud).toBeGreaterThan(quiet + 0.1);
      expect(loud).toBeGreaterThan(0.15);
      // Silence plays after the loud second queued ahead of it, which ends later on a slow
      // machine, so wait for the level to fall rather than reading it at a fixed moment.
      await play(0, 12);
      let silent = Infinity;
      await expect
        .poll(async () => (silent = await measure()), { timeout: 5000 })
        .toBeLessThan(0.04);
      writeFileSync(
        test.info().outputPath(`sphere-${renderer}-audio-check.json`),
        JSON.stringify(
          {
            renderer,
            quiet,
            loud,
            silent,
            source:
              'Synthetic harmonic PCM played through the actual widget SDK output analyser; user microphone muted. No live agent or provider request.',
          },
          null,
          2,
        ),
      );
      await page.getByRole('button', { name: 'End conversation', exact: true }).click();
      await expect(page.locator('elevenlabs-convai')).toHaveCount(0);
    });
});
