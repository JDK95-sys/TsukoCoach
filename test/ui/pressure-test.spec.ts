import { test, expect, type Page, type WebSocketRoute } from '@playwright/test';

// The pressure test: four marks a call can reach, lit by a text-only referee that reads the
// transcript, a score after the call, and a deck of challenges to start from. The voice call,
// the referee and every API response are simulated.
test.use({
  launchOptions: {
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
    ],
  },
  permissions: ['microphone', 'clipboard-read', 'clipboard-write'],
});
const greeting =
  "Hi, I'm Tsuko. Tell me about a business idea you're weighing, and we'll leave with one small step you can actually test.";
const refereeUrl =
  'wss://api.elevenlabs.io/v1/convai/conversation?agent_id=referee&conversation_signature=fake-local-test';

async function studio(page: Page, { marks = true, referee = true } = {}) {
  const sockets: {
    voice?: WebSocketRoute;
    referee?: WebSocketRoute;
    inbox: string[];
    claims: unknown[];
  } = { inbox: [], claims: [] };
  await page.route('**/api/status', route =>
    route.fulfill({
      json: {
        ready: true,
        signedIn: true,
        invited: true,
        marks,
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
  await page.route('**/api/referee', route => {
    sockets.claims.push(route.request().postDataJSON());
    return referee
      ? route.fulfill({ json: { refereeUrl } })
      : route.fulfill({ status: 503, json: { error: 'marks_unavailable' } });
  });
  await page.routeWebSocket('wss://api.elevenlabs.io/**', ws => {
    const isReferee = ws.url().includes('agent_id=referee');
    if (isReferee) sockets.referee = ws;
    else sockets.voice = ws;
    ws.onMessage(raw => {
      const message = JSON.parse(String(raw));
      if (message.type === 'conversation_initiation_client_data')
        ws.send(
          JSON.stringify({
            type: 'conversation_initiation_metadata',
            conversation_initiation_metadata_event: {
              conversation_id: isReferee ? 'conv_referee' : 'conv_voice',
              agent_output_audio_format: 'pcm_16000',
              user_input_audio_format: 'pcm_16000',
            },
          }),
        );
      if (isReferee && message.type === 'user_message') sockets.inbox.push(message.text);
    });
  });
  return sockets;
}
const verdict = (socket: WebSocketRoute, marks: unknown[]) =>
  socket.send(
    JSON.stringify({
      type: 'agent_response',
      agent_response_event: { agent_response: JSON.stringify({ marks }), event_id: 1 },
    }),
  );
async function call(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Begin a conversation', exact: true }).click();
  await page.getByRole('checkbox', { name: /I’m 18 or older/ }).check();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('button', { name: 'Call Tsuko', exact: true }).click();
  // Sharp mode appears once the call is live.
  await expect(page.getByRole('switch', { name: 'Sharp mode' })).toBeVisible();
}
const mark = (page: Page, name: string) => page.locator('.marks-row li').filter({ hasText: name });

test('a call lights each mark the referee finds and scores the call when it ends', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const sockets = await studio(page);
  await call(page);
  await expect(
    page.getByRole('list', { name: 'Pressure test, 0 of 4 marks reached' }),
  ).toBeVisible();
  await expect(page.locator('.marks-line')).toContainText(
    'Say what the idea should achieve, and for whom.',
  );
  expect(sockets.claims).toEqual([{ sessionId: 'b1e61e74-1bf7-4f48-b36a-b48bb2ae0f4e' }]);

  sockets.voice!.send(
    JSON.stringify({
      type: 'agent_response',
      agent_response_event: { agent_response: greeting, event_id: 1 },
    }),
  );
  // The referee reads the transcript, one update at a time. (Lines that arrive before its
  // connection is open go together in the first update, so the greeting goes alone first.)
  await expect.poll(() => sockets.inbox).toEqual([`TSUKO: ${greeting}`]);
  sockets.voice!.send(
    JSON.stringify({
      type: 'user_transcript',
      user_transcription_event: {
        user_transcript: 'A fictional bakery wants AI to write its newsletter.',
        event_id: 2,
      },
    }),
  );
  // The next line waits for the verdict on the last update.
  await page.waitForTimeout(300);
  expect(sockets.inbox).toHaveLength(1);
  verdict(sockets.referee!, []);
  await expect
    .poll(() => sockets.inbox.at(-1))
    .toBe('PERSON: A fictional bakery wants AI to write its newsletter.');
  verdict(sockets.referee!, [
    { stage: 'goal', summary: 'Free two Friday hours with AI-drafted newsletters' },
  ]);
  await expect(mark(page, 'Goal')).toHaveClass(/is-reached/);
  await expect(page.locator('.marks-line')).toContainText('Goal set');
  await expect(page.locator('.marks-line')).toContainText(
    'Free two Friday hours with AI-drafted newsletters',
  );
  // Screen readers hear the mark once, not every change of the line under the marks.
  await expect(page.locator('.marks-track [aria-live="polite"]')).toHaveText(
    'Goal reached: Free two Friday hours with AI-drafted newsletters',
  );
  await expect(page.locator('.marks-line')).toHaveAttribute('aria-hidden', 'true');
  await expect(
    page.getByRole('list', { name: 'Pressure test, 1 of 4 marks reached' }),
  ).toBeVisible();
  // The orb's edge pulses for a new mark.
  await expect(page.locator('.sharp-edge.is-mark')).toHaveCount(1);
  verdict(sockets.referee!, [
    { stage: 'weak_spot', summary: 'Regulars may notice generic copy' },
    { stage: 'better_approach', summary: 'Prompt with three past issues as examples' },
  ]);
  await expect(mark(page, 'Weak spot')).toHaveClass(/is-reached/);
  await expect(mark(page, 'Better plan')).toHaveClass(/is-reached/);
  await expect(mark(page, 'Test')).not.toHaveClass(/is-reached/);

  // The last exchange is scored after the call; the call itself ends at once.
  sockets.voice!.send(
    JSON.stringify({
      type: 'agent_response',
      agent_response_event: {
        agent_response: 'Draft two issues with AI and time the edits.',
        event_id: 3,
      },
    }),
  );
  await page.getByRole('button', { name: 'End conversation', exact: true }).click();
  const result = page.getByRole('region', { name: 'Pressure test' });
  await expect(result).toBeVisible();
  // That line went out before the call ended; its verdict is still awaited after the call.
  await expect
    .poll(() => sockets.inbox.at(-1))
    .toBe('TSUKO: Draft two issues with AI and time the edits.');
  await expect(result).toContainText('Scoring the last exchange…');
  verdict(sockets.referee!, [
    { stage: 'experiment', summary: 'Draft two issues with AI and time the edits' },
  ]);
  await expect(result.locator('.pressure-score')).toHaveText('4of 4 marks');
  await expect(result).toContainText('All four marks.');
  await expect(result.locator('li.is-reached')).toHaveCount(4);
  await result.getByRole('button', { name: 'Copy as a brief' }).click();
  await expect(result.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    [
      'Tsuko pressure test: 4 of 4 marks',
      'Goal: Free two Friday hours with AI-drafted newsletters',
      'Weak spot: Regulars may notice generic copy',
      'Better plan: Prompt with three past issues as examples',
      'Test: Draft two issues with AI and time the edits',
    ].join('\n'),
  );
  // Leaving the end screen clears the marks.
  await page.getByRole('button', { name: /^Back to the studio/ }).click();
  await expect(page.getByRole('region', { name: 'Pressure test' })).toHaveCount(0);
});

test('a score that misses a mark says what to try next time', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const sockets = await studio(page);
  await call(page);
  await expect.poll(() => Boolean(sockets.referee)).toBe(true);
  sockets.voice!.send(
    JSON.stringify({
      type: 'agent_response',
      agent_response_event: { agent_response: greeting, event_id: 1 },
    }),
  );
  await expect.poll(() => sockets.inbox.length).toBe(1);
  verdict(sockets.referee!, [{ stage: 'goal', summary: 'Answer review emails within the hour' }]);
  await expect(mark(page, 'Goal')).toHaveClass(/is-reached/);
  await page.getByRole('button', { name: 'End conversation', exact: true }).click();
  const result = page.getByRole('region', { name: 'Pressure test' });
  await expect(result.locator('.pressure-score')).toHaveText('1of 4 marks');
  await expect(result).toContainText(
    'No weak spot yet. Next time, ask Tsuko what would break this idea.',
  );
  await expect(result.locator('li').filter({ hasText: 'Weak spot' })).toContainText('Not reached');
});

test('when marks are off, or the referee is unavailable, the call is unchanged', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const off = await studio(page, { marks: false });
  await call(page);
  await expect(page.locator('.marks-track')).toHaveCount(0);
  expect(off.claims).toEqual([]);
  await page.getByRole('button', { name: 'End conversation', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Back to the studio/ })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Pressure test' })).toHaveCount(0);
});

test('a referee that cannot be reached says so and the call carries on', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await studio(page, { referee: false });
  await call(page);
  await expect(page.locator('.marks-line')).toContainText(
    'Marks are paused for the rest of this call.',
  );
  await expect(page.getByRole('button', { name: 'End conversation', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'End conversation', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Back to the studio/ })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Pressure test' })).toHaveCount(0);
});

test('a referee lost partway keeps its marks and the score says it may be incomplete', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const sockets = await studio(page);
  await call(page);
  await expect.poll(() => Boolean(sockets.referee)).toBe(true);
  sockets.voice!.send(
    JSON.stringify({
      type: 'agent_response',
      agent_response_event: { agent_response: greeting, event_id: 1 },
    }),
  );
  await expect.poll(() => sockets.inbox.length).toBe(1);
  verdict(sockets.referee!, [{ stage: 'goal', summary: 'Answer review emails within the hour' }]);
  await expect(mark(page, 'Goal')).toHaveClass(/is-reached/);
  await sockets.referee!.close();
  await expect(page.locator('.marks-line')).toContainText('Paused');
  await expect(page.getByRole('button', { name: 'End conversation', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'End conversation', exact: true }).click();
  const result = page.getByRole('region', { name: 'Pressure test' });
  await expect(result.locator('.pressure-score')).toHaveText('1of 4 marks');
  await expect(result).toContainText(
    'Scoring stopped partway through the call, so a mark may be missing.',
  );
});

test('the deck deals a challenge, never the same one twice in a row, and it follows the person into the call', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await studio(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Or deal me a challenge', exact: true }).click();
  const card = page.locator('.starter.is-dealt');
  await expect(card).toContainText('Dealt challenge');
  const first = await card.locator('p').textContent();
  await page.getByRole('button', { name: 'Deal another challenge', exact: true }).click();
  await expect(card.locator('p')).not.toHaveText(first!);
  const line = (await card.locator('p').textContent())!.replace(/[“”]/g, '');
  await card.getByRole('button', { name: 'Begin with this line', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText(line);
  // Picking one of the three starting points replaces the dealt card.
  await page.getByRole('button', { name: 'Close dialog' }).click();
  await page.getByRole('button', { name: /Spot the blind spots/ }).click();
  await expect(page.locator('.starter')).toContainText('Your opening line');
  await expect(page.locator('.starter.is-dealt')).toHaveCount(0);
});

test('the home page explains the four marks only when calls have them', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await studio(page);
  await page.goto('/');
  const promise = page.locator('.conversation-promise');
  await expect(promise).toContainText('Four marks.');
  for (const name of ['Goal', 'Weak spot', 'Better plan', 'Test'])
    await expect(promise.locator('b', { hasText: name })).toBeVisible();
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await studio(page, { marks: false });
  await page.reload();
  await expect(promise).toContainText('Say it out loud.');
  await expect(promise.locator('.promise-marks')).toHaveCount(0);
});

test('the motion sandbox shows the marks at the moments the example reaches them', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await studio(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Watch an example' }).first().click();
  await page.getByRole('button', { name: 'Explore the interface', exact: true }).click();
  await page.getByRole('button', { name: 'The question', exact: true }).click();
  await expect(
    page.getByRole('list', { name: 'Pressure test, 1 of 4 marks reached' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'The brief', exact: true }).click();
  await expect(
    page.getByRole('list', { name: 'Pressure test, 4 of 4 marks reached' }),
  ).toBeVisible();
});
