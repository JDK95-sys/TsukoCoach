import test from 'node:test';
import assert from 'node:assert/strict';
import { readVerdict, Referee, type Mark } from '../src/referee.ts';

const url =
  'wss://api.elevenlabs.io/v1/convai/conversation?agent_id=referee&conversation_signature=fake';
class FakeSocket {
  sent: Record<string, unknown>[] = [];
  closed = false;
  private listeners = new Map<string, ((event: unknown) => void)[]>();
  addEventListener(type: string, listener: (event: unknown) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  send(data: string) {
    if (this.closed) throw new Error('closed');
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.closed = true;
  }
  emit(type: string, event: unknown = {}) {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
  message(value: unknown) {
    this.emit('message', { data: JSON.stringify(value) });
  }
  verdict(marks: unknown[]) {
    this.message({
      type: 'agent_response',
      agent_response_event: { agent_response: JSON.stringify({ marks }) },
    });
  }
  get texts() {
    return this.sent.filter(item => item.type === 'user_message').map(item => item.text);
  }
}
function referee() {
  const socket = new FakeSocket();
  const marks: Mark[][] = [];
  let lost = 0;
  const instance = new Referee(
    url,
    value => marks.push(value),
    () => {
      lost++;
    },
    () => socket as unknown as WebSocket,
  );
  return {
    instance,
    socket,
    marks,
    get lost() {
      return lost;
    },
  };
}
const ready = (socket: FakeSocket) => {
  socket.emit('open');
  socket.message({
    type: 'conversation_initiation_metadata',
    conversation_initiation_metadata_event: { conversation_id: 'c' },
  });
};

test('a verdict is read leniently but only valid marks get through', () => {
  assert.deepEqual(readVerdict('{"marks":[{"stage":"goal","summary":"Free two Friday hours"}]}'), [
    { stage: 'goal', summary: 'Free two Friday hours' },
  ]);
  // Code fences and stray text around the JSON are tolerated.
  assert.deepEqual(
    readVerdict('```json\n{"marks":[{"stage":"experiment","summary":"Ask ten accounts"}]}\n```'),
    [{ stage: 'experiment', summary: 'Ask ten accounts' }],
  );
  for (const reply of [
    '',
    'No marks yet.',
    '{"marks":[]}',
    '{"marks":"goal"}',
    '{not json}',
    '[]',
    'null',
  ])
    assert.deepEqual(readVerdict(reply), [], reply);
  // Unknown stages, duplicates, empty and non-text summaries are dropped.
  assert.deepEqual(
    readVerdict(
      JSON.stringify({
        marks: [
          { stage: 'bonus', summary: 'x' },
          { stage: 'goal', summary: 'First' },
          { stage: 'goal', summary: 'Second' },
          { stage: 'weak_spot', summary: '   ' },
          { stage: 'better_approach', summary: 42 },
          null,
        ],
      }),
    ),
    [{ stage: 'goal', summary: 'First' }],
  );
  // A summary is one tidy line of at most fourteen words and 110 characters.
  const long = readVerdict(
    JSON.stringify({
      marks: [{ stage: 'goal', summary: `one\ntwo\tthree ${'word '.repeat(30)}` }],
    }),
  )[0].summary;
  assert.equal(long, `one two three ${'word '.repeat(11).trim()}`);
  assert.ok(
    readVerdict(
      JSON.stringify({
        marks: [
          { stage: 'goal', summary: 'x'.repeat(40) + ' ' + 'y'.repeat(40) + ' ' + 'z'.repeat(40) },
        ],
      }),
    )[0].summary.length <= 110,
  );
});

test('the referee waits for the conversation, then sends one transcript update at a time', () => {
  const r = referee();
  r.instance.add({ id: 'agent:1', role: 'agent', message: 'Hi, I am Tsuko.' });
  assert.deepEqual(r.socket.texts, []);
  r.socket.emit('open');
  assert.deepEqual(r.socket.sent, [{ type: 'conversation_initiation_client_data' }]);
  r.socket.message({
    type: 'conversation_initiation_metadata',
    conversation_initiation_metadata_event: { conversation_id: 'c' },
  });
  assert.deepEqual(r.socket.texts, ['TSUKO: Hi, I am Tsuko.']);
  // Lines that arrive while a verdict is outstanding go together in the next update; repeats are ignored.
  r.instance.add({ id: 'user:2', role: 'user', message: ' We want two Friday hours back. ' });
  r.instance.add({ id: 'user:2', role: 'user', message: 'We want two Friday hours back.' });
  r.instance.add({ id: 'agent:3', role: 'agent', message: 'Two hours is a clear prize.' });
  r.instance.add({ id: 'agent:4', role: 'agent', message: '   ' });
  assert.equal(r.socket.texts.length, 1);
  r.socket.verdict([]);
  assert.deepEqual(
    r.socket.texts.at(-1),
    'PERSON: We want two Friday hours back.\nTSUKO: Two hours is a clear prize.',
  );
  r.socket.verdict([{ stage: 'goal', summary: 'Two Friday hours back' }]);
  assert.deepEqual(r.marks, [[{ stage: 'goal', summary: 'Two Friday hours back' }]]);
  // Pings are answered so the connection stays open.
  r.socket.message({ type: 'ping', ping_event: { event_id: 7, ping_ms: 40 } });
  assert.deepEqual(r.socket.sent.at(-1), { type: 'pong', event_id: 7 });
});

test('a verdict that never comes does not block later updates', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const r = referee();
  ready(r.socket);
  r.instance.add({ id: 'user:1', role: 'user', message: 'First.' });
  r.instance.add({ id: 'user:2', role: 'user', message: 'Second.' });
  assert.equal(r.socket.texts.length, 1);
  t.mock.timers.tick(12_000);
  assert.deepEqual(r.socket.texts, ['PERSON: First.', 'PERSON: Second.']);
});

test('after the call it sends the rest, waits for the last verdict, then closes', async () => {
  const r = referee();
  ready(r.socket);
  r.instance.add({ id: 'user:1', role: 'user', message: 'Can you give me a test?' });
  r.instance.add({ id: 'agent:2', role: 'agent', message: 'Ask ten accounts one question.' });
  let finished = false;
  const done = r.instance.finish().then(() => {
    finished = true;
  });
  await Promise.resolve();
  assert.equal(finished, false);
  r.socket.verdict([]);
  assert.equal(
    r.socket.texts.at(-1),
    'TSUKO: Ask ten accounts one question.\n(The call has ended.)',
  );
  await Promise.resolve();
  assert.equal(finished, false);
  r.socket.verdict([{ stage: 'experiment', summary: 'Ask ten accounts one question' }]);
  await done;
  assert.equal(r.socket.closed, true);
  assert.deepEqual(r.marks.at(-1), [
    { stage: 'experiment', summary: 'Ask ten accounts one question' },
  ]);
  assert.equal(r.lost, 0);
  // With nothing left to judge, finishing closes at once.
  const idle = referee();
  ready(idle.socket);
  await idle.instance.finish();
  assert.equal(idle.socket.closed, true);
});

test('finishing gives up after the time limit', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const r = referee();
  ready(r.socket);
  r.instance.add({ id: 'user:1', role: 'user', message: 'Hello.' });
  const done = r.instance.finish(6000);
  t.mock.timers.tick(6000);
  await done;
  assert.equal(r.socket.closed, true);
});

test('a lost or refused connection is reported once and never throws into the call', async () => {
  const r = referee();
  ready(r.socket);
  r.socket.emit('error');
  r.socket.emit('close');
  assert.equal(r.lost, 1);
  r.instance.add({ id: 'user:1', role: 'user', message: 'Still talking.' });
  assert.deepEqual(r.socket.texts, []);
  await r.instance.finish();
  // Only ElevenLabs' secure endpoint is ever opened.
  let opened = false,
    lost = 0;
  new Referee(
    'wss://attacker.invalid/x',
    () => undefined,
    () => {
      lost++;
    },
    () => {
      opened = true;
      return new FakeSocket() as unknown as WebSocket;
    },
  );
  new Referee(
    'not a url',
    () => undefined,
    () => {
      lost++;
    },
    () => {
      opened = true;
      return new FakeSocket() as unknown as WebSocket;
    },
  );
  await Promise.resolve();
  assert.equal(opened, false);
  assert.equal(lost, 2);
  // A socket that fails to send counts as lost too.
  const broken = referee();
  broken.socket.closed = true;
  ready(broken.socket);
  assert.equal(broken.lost, 1);
});
