import { test, expect, type Page, type WebSocketRoute } from '@playwright/test';
import { deck } from '../../src/starters';

// The guidance a first-time visitor relies on: what sign-in needs, a starting line that follows
// them into the call, the language chosen before the call, and Tsuko's words staying readable
// above the call controls. Only HTTP and the voice socket are simulated.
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
const greeting =
  "Hi, I'm Tsuko. Tell me about a business idea you're weighing, and we'll leave with one small step you can actually test. Keep it fictional or public, so no names or business secrets. What's on your mind?";
const line =
  'A fictional team wants to upload customer records into a public AI tool. Challenge that approach.';

async function signedIn(page: Page) {
  let socket: WebSocketRoute | undefined;
  await page.route('**/api/status', route =>
    route.fulfill({
      json: {
        ready: true,
        signedIn: true,
        invited: true,
        availability: { callsLeft: null, blockedReason: null },
      },
    }),
  );
  await page.route('**/api/session', route =>
    route.fulfill({
      json: {
        sessionId: 'b1e61e74-1bf7-4f48-b36a-b48bb2ae0f4e',
        signedUrl:
          'wss://api.elevenlabs.io/v1/convai/conversation?agent_id=fake&conversation_signature=fake-local-test',
        maxDurationSeconds: 600,
      },
    }),
  );
  await page.routeWebSocket('wss://api.elevenlabs.io/**', ws => {
    socket = ws;
    ws.onMessage(raw => {
      if (JSON.parse(String(raw)).type === 'conversation_initiation_client_data')
        ws.send(
          JSON.stringify({
            type: 'conversation_initiation_metadata',
            conversation_initiation_metadata_event: {
              conversation_id: 'conv_first_visit',
              agent_output_audio_format: 'pcm_16000',
              user_input_audio_format: 'pcm_16000',
            },
          }),
        );
    });
  });
  return {
    get socket() {
      return socket!;
    },
  };
}
async function wordsClearControls(page: Page) {
  // Measure once the card and the controls have finished arriving.
  for (const selector of ['.live-words', '.session-controls'])
    await page.locator(selector).evaluate(element =>
      Promise.all(
        element
          .getAnimations({ subtree: true })
          .filter(animation => animation.effect?.getTiming().iterations !== Infinity)
          .map(animation => animation.finished),
      ),
    );
  const words = (await page.locator('.live-words').boundingBox())!;
  const controls = (await page.locator('.session-controls').boundingBox())!;
  return words.y + words.height <= controls.y;
}

test('sign-in says it is by invitation and gives everyone else the example session', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/status', route =>
    route.fulfill({
      json: {
        ready: true,
        signedIn: false,
        invited: false,
      },
    }),
  );
  await page.goto('/');
  await expect(page.getByText('Talk through a business idea, out loud.')).toBeVisible();
  await page.getByRole('button', { name: 'Sign in to talk', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();
  await expect(
    page.getByText(
      'Tsuko is invitation-only for now. Sign in with the email address your invitation went to.',
    ),
  ).toBeVisible();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Watch an example', exact: true })
    .click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Play with sound', exact: true })).toBeVisible();
});

test('the privacy notice links the policy, the terms and help, which link each other', async ({
  page,
}) => {
  await page.route('**/api/status', route =>
    route.fulfill({ json: { ready: true, signedIn: false, invited: false } }),
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Privacy', exact: true }).click();
  const pages = [
    ['Full privacy policy', '/privacy/', 'Privacy policy'],
    ['Terms of use', '/terms/', 'Terms of use'],
    ['Help & contact', '/support/', 'Help &amp; contact'],
  ] as const;
  for (const [link, path, title] of pages) {
    await expect(page.getByRole('dialog').getByRole('link', { name: link })).toHaveAttribute(
      'href',
      path,
    );
    const response = await page.request.get(path);
    expect(response.status()).toBe(200);
    const html = await response.text();
    expect(html).toContain(`<title>${title} · Tsuko</title>`);
    for (const [, other] of pages) if (other !== path) expect(html).toContain(`href="${other}"`);
  }
});

test('a starting point leads into the call and stays in view until the person speaks', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const voice = await signedIn(page);
  await page.goto('/');
  await page.getByRole('button', { name: /Spot the blind spots/ }).click();
  await expect(page.getByRole('button', { name: /Spot the blind spots/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Begin with this line', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText(line);
  // The conversation language is chosen here, where it applies, and reaches the voice widget.
  await dialog.getByRole('button', { name: 'Nederlands', exact: true }).click();
  await expect(
    dialog.getByRole('group', { name: 'Tsuko speaks' }).getByRole('button', { name: 'Nederlands' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(
    dialog.getByText(
      'Next, allow the microphone if you’re asked. Then tap Call Tsuko to start talking.',
    ),
  ).toBeVisible();
  await page.getByRole('checkbox', { name: /I’m 18 or older/ }).check();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();

  // Ready: Call Tsuko is the one thing to do; the tone and transcript wait for the call.
  await expect(page.getByRole('button', { name: 'Call Tsuko', exact: true })).toBeVisible();
  await expect(page.locator('elevenlabs-convai')).toHaveAttribute('override-language', 'nl');
  await expect(page.locator('.call-cue')).toContainText(line);
  await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible();
  // It all fits above Cancel here; on a window too short for that, the screen fades out under it.
  await expect(page.locator('.voice-room')).not.toHaveClass(/is-crowded/);
  await page.setViewportSize({ width: 360, height: 480 });
  await expect(page.locator('.voice-room')).toHaveClass(/is-crowded/);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.voice-room')).not.toHaveClass(/is-crowded/);
  await expect(page.getByRole('switch', { name: 'Sharp mode' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /View live transcript/ })).toHaveCount(0);

  await page.getByRole('button', { name: 'Call Tsuko', exact: true }).click();
  await expect(page.getByRole('switch', { name: 'Sharp mode' })).toBeVisible();
  voice.socket.send(
    JSON.stringify({
      type: 'agent_response',
      agent_response_event: { agent_response: greeting, event_id: 1 },
    }),
  );
  await expect(page.locator('.live-cue')).toContainText(line);
  expect(await wordsClearControls(page)).toBe(true);
  voice.socket.send(
    JSON.stringify({
      type: 'user_transcript',
      user_transcription_event: {
        user_transcript: 'A fictional team wants to upload customer records.',
        event_id: 2,
      },
    }),
  );
  await expect(
    page.getByText('A fictional team wants to upload customer records.', { exact: true }),
  ).toBeVisible();
  await expect(page.locator('.live-cue')).toHaveCount(0);
  await page.getByRole('button', { name: 'End conversation', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Back to the studio/ })).toBeVisible();
});

for (const [width, height] of [
  [375, 667],
  [390, 664],
  [1280, 720],
  [1440, 780],
] as const) {
  test(`${width}x${height}: Tsuko's latest words stay above the call controls`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const voice = await signedIn(page);
    await page.goto('/');
    await page.getByRole('button', { name: 'Begin a conversation', exact: true }).click();
    await page.getByRole('checkbox', { name: /I’m 18 or older/ }).check();
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Call Tsuko', exact: true })).toBeInViewport();
    await page.getByRole('button', { name: 'Call Tsuko', exact: true }).click();
    await expect(page.getByRole('switch', { name: 'Sharp mode' })).toBeVisible();
    voice.socket.send(
      JSON.stringify({
        type: 'agent_response',
        agent_response_event: { agent_response: greeting, event_id: 1 },
      }),
    );
    await expect(page.locator('.live-words')).toContainText('What');
    expect(await wordsClearControls(page)).toBe(true);
    await expect(page.locator('.presence-label')).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  });
}
test('a long dealt line under Tsuko’s words leaves the whole call in view', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const voice = await signedIn(page);
  await page.goto('/');
  // The deck's longest line takes two lines under Tsuko's words here. The deal is random, so fix
  // it for this one click: the third of the twelve cards.
  const longestCard = deck.reduce((a, b) => (a.prompt.length >= b.prompt.length ? a : b));
  const longest = longestCard.prompt;
  const draw = (deck.indexOf(longestCard) + 0.5) / deck.length;
  await page.evaluate(value => {
    Object.assign(window, { random: Math.random });
    Math.random = () => value;
  }, draw);
  await page.getByRole('button', { name: 'Or deal me a challenge', exact: true }).click();
  await page.evaluate(() => (Math.random = (window as unknown as { random: () => number }).random));
  const card = page.locator('.starter.is-dealt');
  await expect(card).toContainText(longest);
  await card.getByRole('button', { name: 'Begin with this line', exact: true }).click();
  await page.getByRole('checkbox', { name: /I’m 18 or older/ }).check();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('button', { name: 'Call Tsuko', exact: true }).click();
  await expect(page.getByRole('switch', { name: 'Sharp mode' })).toBeVisible();
  voice.socket.send(
    JSON.stringify({
      type: 'agent_response',
      agent_response_event: { agent_response: greeting, event_id: 1 },
    }),
  );
  await expect(page.locator('.live-cue')).toContainText(longest);
  expect(await wordsClearControls(page)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(
    true,
  );
});
