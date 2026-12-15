import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { SessionController, type VoiceCall } from '../src/session.ts';
import type { Mark, RefereeLink } from '../src/referee.ts';
import type { PartialOptions } from '@elevenlabs/client';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
}
function fixture() {
  let stopped = 0,
    tokenCalls = 0,
    ended = 0;
  const sent: string[] = [];
  const mutes: boolean[] = [];
  const reports: string[] = [];
  const tracks = [{ enabled: true }];
  const updates: string[] = [];
  const outputs: { outputDeviceId: string }[] = [];
  let activity = 0;
  const routes: boolean[] = [];
  const stream = {
    getTracks: () => [
      {
        stop: () => {
          stopped++;
        },
      },
    ],
  } as unknown as MediaStream;
  const call: VoiceCall = {
    endSession: async () => {
      ended++;
    },
    setMicMuted: value => {
      mutes.push(value);
    },
    sendUserMessage: value => {
      sent.push(value);
    },
    inputTracks: () => tracks,
    sendUserActivity: () => {
      activity++;
    },
    sendContextualUpdate: text => {
      updates.push(text);
    },
    changeOutputDevice: async options => {
      outputs.push(options);
    },
  };
  let callbacks!: PartialOptions;
  const deps = {
    permission: async () => stream,
    ticket: async (_signal: AbortSignal) => {
      tokenCalls++;
      return {
        signedUrl:
          'wss://api.elevenlabs.io/v1/convai/conversation?agent_id=fake&conversation_signature=fake',
        sessionId: 'session',
        maxDurationSeconds: 600,
      };
    },
    connect: async (options: PartialOptions) => {
      callbacks = options;
      return call;
    },
    report: async (sessionId: string, status: 'started' | 'cancelled') => {
      reports.push(`${sessionId}:${status}`);
    },
    now: () => 0,
    audioRoute: async (on: boolean) => {
      routes.push(on);
    },
  };
  return {
    deps,
    call,
    stream,
    sent,
    mutes,
    reports,
    tracks,
    updates,
    outputs,
    get activity() {
      return activity;
    },
    routes,
    get callbacks() {
      return callbacks;
    },
    get stopped() {
      return stopped;
    },
    get tokenCalls() {
      return tokenCalls;
    },
    get ended() {
      return ended;
    },
  };
}
test('speaker preference spans microphone capture and the call, then restores media playback', async t => {
  const original = Object.getOwnPropertyDescriptor(navigator, 'audioSession');
  const audioSession = { type: 'playback' };
  Object.defineProperty(navigator, 'audioSession', { configurable: true, value: audioSession });
  t.after(() =>
    original
      ? Object.defineProperty(navigator, 'audioSession', original)
      : Reflect.deleteProperty(navigator, 'audioSession'),
  );
  const f = fixture();
  f.deps.permission = async () => {
    assert.equal(audioSession.type, 'play-and-record');
    return f.stream;
  };
  f.call.endSession = async () => {
    assert.equal(audioSession.type, 'play-and-record');
  };
  const controller = new SessionController(f.deps);
  await controller.start('en');
  assert.equal(controller.state.phase, 'active');
  assert.equal(audioSession.type, 'play-and-record');
  assert.equal(f.callbacks.preferHeadphonesForIosDevices, false);
  await controller.stop();
  assert.equal(audioSession.type, 'playback');
});
test('denial and cancellation restore the audio route without starting a provider session', async t => {
  const original = Object.getOwnPropertyDescriptor(navigator, 'audioSession');
  const audioSession = { type: 'auto' };
  Object.defineProperty(navigator, 'audioSession', { configurable: true, value: audioSession });
  t.after(() =>
    original
      ? Object.defineProperty(navigator, 'audioSession', original)
      : Reflect.deleteProperty(navigator, 'audioSession'),
  );
  const denied = fixture();
  denied.deps.permission = async () => {
    throw new DOMException('Denied', 'NotAllowedError');
  };
  await new SessionController(denied.deps).start('en');
  assert.equal(audioSession.type, 'auto');
  assert.equal(denied.tokenCalls, 0);
  const f = fixture();
  const permission = deferred<MediaStream>();
  f.deps.permission = () => permission.promise;
  const controller = new SessionController(f.deps);
  const start = controller.start('en');
  await controller.stop('Connection cancelled.');
  assert.equal(audioSession.type, 'auto');
  permission.resolve(f.stream);
  await start;
  assert.equal(audioSession.type, 'auto');
  assert.equal(f.stopped, 1);
  assert.equal(f.tokenCalls, 0);
});
test('unavailable or rejected audio routing never prevents a voice call', async t => {
  const original = Object.getOwnPropertyDescriptor(navigator, 'audioSession');
  t.after(() =>
    original
      ? Object.defineProperty(navigator, 'audioSession', original)
      : Reflect.deleteProperty(navigator, 'audioSession'),
  );
  for (const audioSession of [
    undefined,
    {
      get type() {
        return 'auto';
      },
      set type(_value) {
        throw new Error('Unsupported');
      },
    },
  ]) {
    Object.defineProperty(navigator, 'audioSession', { configurable: true, value: audioSession });
    const f = fixture();
    const controller = new SessionController(f.deps);
    await controller.start('en');
    assert.equal(controller.state.phase, 'active');
    await controller.stop();
    assert.equal(controller.state.phase, 'ended');
  }
});
test('the loudspeaker is asked for once the microphone is granted and given back when the call ends', async () => {
  const f = fixture();
  const controller = new SessionController(f.deps);
  await controller.start('en');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(controller.state.phase, 'active');
  assert.deepEqual(f.routes, [true]);
  await controller.stop();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(f.routes, [true, false]);
  // The same call gives it back only once.
  await controller.stop();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(f.routes, [true, false]);
});
test('a denied or cancelled microphone never asks the device for the loudspeaker', async () => {
  const denied = fixture();
  denied.deps.permission = async () => {
    throw new DOMException('Denied', 'NotAllowedError');
  };
  await new SessionController(denied.deps).start('en');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(denied.routes, []);
  const f = fixture();
  const permission = deferred<MediaStream>();
  f.deps.permission = () => permission.promise;
  const controller = new SessionController(f.deps);
  const start = controller.start('en');
  await controller.stop('Connection cancelled.');
  permission.resolve(f.stream);
  await start;
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(f.routes, []);
});
test('a loudspeaker request that fails, rejects or stalls never touches the call', async () => {
  const stalled = new Promise<void>(() => {});
  for (const audioRoute of [
    async () => {
      throw new Error('AudioRoute plugin is not implemented on ios');
    },
    () => {
      throw new Error('bridge unavailable');
    },
    () => stalled,
  ]) {
    const f = fixture();
    const controller = new SessionController({ ...f.deps, audioRoute });
    await controller.start('en');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(controller.state.phase, 'active');
    assert.equal(controller.state.error, '');
    await controller.stop();
    assert.equal(controller.state.phase, 'ended');
    assert.equal(controller.state.needsReload, false);
  }
});
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1';
const MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';
type Device = { kind: string; label: string; deviceId: string };
const SPEAKER: Device = { kind: 'audiooutput', label: 'Speaker', deviceId: 'spk' };
/**
 * Puts a browser's navigator properties in place of Node's for one test. A test may stub again
 * over an earlier stub; when it ends every stub is undone, newest first, so nothing leaks.
 */
const navigatorStubs: (() => void)[] = [];
function stubNavigator(t: TestContext, props: Record<string, unknown>) {
  const originals = Object.keys(props).map(
    key => [key, Object.getOwnPropertyDescriptor(navigator, key)] as const,
  );
  for (const [key, value] of Object.entries(props))
    Object.defineProperty(navigator, key, { configurable: true, value });
  navigatorStubs.push(() => {
    for (const [key, original] of originals)
      if (original) Object.defineProperty(navigator, key, original);
      else Reflect.deleteProperty(navigator, key);
  });
  if (navigatorStubs.length === 1)
    t.after(() => {
      while (navigatorStubs.length) navigatorStubs.pop()!();
    });
}
/** A device list the browser answers after the microphone is granted; counts how often it is read. */
function deviceList(devices: Device[] | (() => Promise<Device[]>)) {
  let reads = 0;
  return {
    mediaDevices: {
      enumerateDevices: () => {
        reads++;
        return typeof devices === 'function' ? devices() : Promise.resolve(devices);
      },
    },
    get reads() {
      return reads;
    },
  };
}
test('on an iPhone the loudspeaker is chosen as the output device once the widget has a conversation', async t => {
  for (const devices of [
    [{ kind: 'audioinput', label: 'iPhone Microphone', deviceId: 'mic' }, SPEAKER],
    [{ kind: 'audiooutput', label: 'Receiver', deviceId: 'rcv' }, SPEAKER],
  ]) {
    const list = deviceList(devices);
    stubNavigator(t, { userAgent: IPHONE, mediaDevices: list.mediaDevices });
    const f = fixture();
    let readsAtPermission = -1;
    f.deps.permission = async () => {
      readsAtPermission = list.reads;
      return f.stream;
    };
    const controller = new SessionController(f.deps);
    await controller.start('en');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(controller.state.phase, 'active');
    // The list has its labels only after the grant, so it is read then, once.
    assert.equal(readsAtPermission, 0);
    assert.equal(list.reads, 1);
    // The device goes to the conversation, never into the session options the SDK sets up with.
    assert.equal('outputDeviceId' in f.callbacks, false);
    assert.deepEqual(f.outputs, [{ outputDeviceId: 'spk' }]);
    await controller.stop();
  }
  // The widget hands its conversation over before it connects; the choice is made then, once.
  const list = deviceList([SPEAKER]);
  stubNavigator(t, { userAgent: IPHONE, mediaDevices: list.mediaDevices });
  const f = fixture();
  const controller = new SessionController({
    ...f.deps,
    connect: async (_options, _signal, _ready, _starting, registered) => {
      registered?.(f.call);
      assert.deepEqual(f.outputs, []);
      await new Promise(resolve => setImmediate(resolve));
      assert.deepEqual(f.outputs, [{ outputDeviceId: 'spk' }]);
      return f.call;
    },
  });
  await controller.start('en');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(controller.state.phase, 'active');
  assert.deepEqual(f.outputs, [{ outputDeviceId: 'spk' }]);
  await controller.stop();
});
test('a browser that refuses the loudspeaker, or cannot be asked, leaves the call on its own route', async t => {
  const list = deviceList([SPEAKER]);
  stubNavigator(t, { userAgent: IPHONE, mediaDevices: list.mediaDevices });
  for (const changeOutputDevice of [
    async () => {
      throw new DOMException('Device not found', 'NotFoundError');
    },
    () => {
      throw new Error('setSinkId is not supported in this browser');
    },
    undefined,
  ]) {
    const f = fixture();
    if (changeOutputDevice) f.call.changeOutputDevice = changeOutputDevice;
    else delete f.call.changeOutputDevice;
    const controller = new SessionController(f.deps);
    await controller.start('en');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(controller.state.phase, 'active');
    assert.equal(controller.state.error, '');
    await controller.stop();
    assert.equal(controller.state.phase, 'ended');
    assert.equal(controller.state.needsReload, false);
  }
});
test('without a loudspeaker in the device list the call keeps the route the browser picks', async t => {
  for (const devices of [
    [{ kind: 'audioinput', label: 'iPhone Microphone', deviceId: 'mic' }],
    [
      { kind: 'audiooutput', label: 'Receiver', deviceId: 'rcv' },
      { kind: 'audiooutput', label: 'Headphones', deviceId: 'hp' },
    ],
  ]) {
    const list = deviceList(devices);
    stubNavigator(t, { userAgent: IPHONE, mediaDevices: list.mediaDevices });
    const f = fixture();
    const controller = new SessionController(f.deps);
    await controller.start('en');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(controller.state.phase, 'active');
    assert.equal(list.reads, 1);
    assert.equal('outputDeviceId' in f.callbacks, false);
    assert.deepEqual(f.outputs, []);
    await controller.stop();
  }
});
test('a device list that fails or stalls never holds the call for long, or fails it', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const failing = deviceList(async () => {
    throw new DOMException('Denied', 'NotAllowedError');
  });
  stubNavigator(t, { userAgent: IPHONE, mediaDevices: failing.mediaDevices });
  const first = fixture();
  const failed = new SessionController(first.deps);
  await failed.start('en');
  assert.equal(failed.state.phase, 'active');
  assert.equal(failing.reads, 1);
  assert.deepEqual(first.outputs, []);
  await failed.stop();
  assert.equal(failed.state.phase, 'ended');
  // A list that never answers holds the call half a second, then it goes on without it.
  const stalled = deviceList(() => new Promise<Device[]>(() => {}));
  stubNavigator(t, { mediaDevices: stalled.mediaDevices });
  const f = fixture();
  const controller = new SessionController(f.deps);
  const starting = controller.start('en');
  for (let i = 0; i < 5; i++) await Promise.resolve();
  assert.equal(stalled.reads, 1);
  assert.equal(f.tokenCalls, 0);
  t.mock.timers.tick(499);
  for (let i = 0; i < 5; i++) await Promise.resolve();
  assert.equal(f.tokenCalls, 0);
  assert.equal(controller.state.phase, 'connecting');
  t.mock.timers.tick(1);
  await starting;
  assert.equal(controller.state.phase, 'active');
  assert.equal(f.tokenCalls, 1);
  assert.deepEqual(f.outputs, []);
  await controller.stop();
  assert.equal(controller.state.phase, 'ended');
});
test('a desktop keeps its own output device: its device list is never read', async t => {
  // Node's own user agent, then Safari on a Mac, which has no touch screen.
  for (const props of [{}, { userAgent: MAC, platform: 'MacIntel', maxTouchPoints: 0 }]) {
    const list = deviceList([{ kind: 'audiooutput', label: 'Headset', deviceId: 'usb' }, SPEAKER]);
    stubNavigator(t, { ...props, mediaDevices: list.mediaDevices });
    const f = fixture();
    const controller = new SessionController(f.deps);
    await controller.start('en');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(controller.state.phase, 'active');
    assert.equal(list.reads, 0);
    assert.deepEqual(f.outputs, []);
    await controller.stop();
  }
  // An iPad whose Safari presents itself as a Mac is told apart by its touch screen.
  const list = deviceList([SPEAKER]);
  stubNavigator(t, {
    userAgent: MAC,
    platform: 'MacIntel',
    maxTouchPoints: 5,
    mediaDevices: list.mediaDevices,
  });
  const f = fixture();
  const controller = new SessionController(f.deps);
  await controller.start('en');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(list.reads, 1);
  assert.deepEqual(f.outputs, [{ outputDeviceId: 'spk' }]);
  await controller.stop();
});
test('microphone denial does not request a paid token', async () => {
  const f = fixture();
  f.deps.permission = async () => {
    const e = new Error('denied');
    e.name = 'NotAllowedError';
    throw e;
  };
  const controller = new SessionController(f.deps);
  await controller.start('en');
  assert.equal(f.tokenCalls, 0);
  assert.equal(controller.state.phase, 'idle');
  assert.match(controller.state.error, /Microphone access/);
});
test('a voice widget that cannot load stops the call before a ticket holds a place', async () => {
  const f = fixture();
  const controller = new SessionController({
    ...f.deps,
    widget: async () => {
      throw new Error('Widget unavailable');
    },
  });
  await controller.start('en');
  assert.equal(f.tokenCalls, 0);
  assert.equal(f.stopped, 1);
  assert.equal(controller.state.phase, 'idle');
  assert.match(controller.state.error, /couldn’t load/);
  assert.deepEqual(f.reports, []);
});
test('cancellation while microphone permission is pending stops late tracks and never starts voice', async () => {
  const f = fixture();
  const permission = deferred<MediaStream>();
  f.deps.permission = () => permission.promise;
  const controller = new SessionController(f.deps);
  const starting = controller.start('en');
  await controller.stop('Connection cancelled.');
  permission.resolve(f.stream);
  await starting;
  assert.equal(f.stopped, 1);
  assert.equal(f.tokenCalls, 0);
  assert.equal(controller.state.phase, 'idle');
});
test('late SDK connection after cancellation is closed, with no active session revived', async () => {
  const f = fixture();
  const connection = deferred<VoiceCall>();
  f.deps.connect = () => connection.promise;
  const controller = new SessionController(f.deps);
  const starting = controller.start('en');
  await new Promise(resolve => setImmediate(resolve));
  const stopping = controller.stop('Connection cancelled.');
  connection.resolve(f.call);
  await Promise.all([starting, stopping]);
  assert.ok(f.ended >= 1);
  assert.equal(controller.state.phase, 'idle');
  assert.equal(f.stopped, 1);
  // It never connected, so it gives its place back and is never counted.
  assert.deepEqual(f.reports, ['session:cancelled']);
});
test("a call that fails to start keeps the widget's reason for the error's details", async () => {
  const f = fixture();
  const controller = new SessionController({
    ...f.deps,
    connect: async options => {
      options.onError?.('widget_connection_failed', { reason: 'Could not start audio source' });
      throw new Error('Widget connection failed');
    },
  });
  await controller.start('en');
  for (let i = 0; i < 10 && controller.state.phase !== 'idle'; i++)
    await new Promise(resolve => setImmediate(resolve));
  assert.match(controller.state.error, /voice connection was interrupted/);
  assert.equal(controller.state.errorDetail, 'Could not start audio source');
  assert.deepEqual(f.reports, ['session:cancelled']);
  controller.reset();
  assert.equal(controller.state.errorDetail, '');
});
test('a call is counted once it connects, and ending it never uncounts it', async () => {
  const f = fixture();
  const controller = new SessionController(f.deps);
  await controller.start('en');
  assert.equal(controller.state.phase, 'active');
  await controller.stop();
  assert.deepEqual(f.reports, ['session:started']);
});
test('a lost start report is retried, and the call goes on meanwhile', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fixture();
  let failures = 2;
  const controller = new SessionController({
    ...f.deps,
    report: async (sessionId, status) => {
      if (failures-- > 0) throw new Error('offline');
      f.reports.push(`${sessionId}:${status}`);
    },
  });
  await controller.start('en');
  assert.equal(controller.state.phase, 'active');
  for (const ms of [2000, 4000]) {
    for (let i = 0; i < 5; i++) await Promise.resolve();
    t.mock.timers.tick(ms);
  }
  for (let i = 0; i < 5; i++) await Promise.resolve();
  assert.deepEqual(f.reports, ['session:started']);
  await controller.stop();
});
test('mute, sharp consent, language and transcript cleanup work through the SDK boundary', async () => {
  const f = fixture();
  const controller = new SessionController(f.deps);
  await controller.start('nl');
  assert.equal(controller.state.phase, 'active');
  assert.equal(f.callbacks.overrides?.agent?.language, 'nl');
  f.callbacks.onMessage?.({ role: 'user', source: 'user', event_id: 1, message: 'fictional idea' });
  assert.equal(controller.state.lines.length, 1);
  controller.mute();
  assert.deepEqual(f.mutes, [true]);
  controller.sharp(true);
  controller.sharp(false);
  assert.equal(f.sent.length, 2);
  await controller.stop();
  assert.equal(controller.state.phase, 'ended');
  assert.equal(controller.state.lines.length, 0);
  f.callbacks.onMessage?.({ role: 'agent', source: 'ai', event_id: 2, message: 'late event' });
  assert.equal(controller.state.lines.length, 0);
});
test('mute also disables the capture tracks at their source and re-enables them on unmute', async () => {
  const f = fixture();
  const controller = new SessionController(f.deps);
  await controller.start('en');
  assert.equal(f.tracks[0].enabled, true);
  controller.mute();
  assert.deepEqual(f.mutes, [true]);
  assert.equal(f.tracks[0].enabled, false);
  assert.match(f.updates.at(-1)!, /muted their microphone/);
  controller.mute();
  assert.deepEqual(f.mutes, [true, false]);
  assert.equal(f.tracks[0].enabled, true);
  assert.match(f.updates.at(-1)!, /unmuted/);
  await controller.stop();
  assert.equal(f.tracks[0].enabled, false);
  assert.equal(f.mutes.at(-1), true);
});
test("a muted call holds the agent's turn until the person unmutes or the call ends", async t => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const f = fixture();
  const controller = new SessionController(f.deps);
  await controller.start('en');
  assert.equal(f.activity, 0);
  controller.mute();
  t.mock.timers.tick(9500);
  assert.ok(f.activity >= 3, `activity ${f.activity}`);
  controller.mute();
  const atUnmute = f.activity;
  t.mock.timers.tick(9000);
  assert.equal(f.activity, atUnmute);
  controller.mute();
  t.mock.timers.tick(3000);
  assert.ok(f.activity > atUnmute);
  const atStop = f.activity;
  await controller.stop();
  t.mock.timers.tick(9000);
  assert.equal(f.activity, atStop);
});
test('a call without source tracks still mutes through the SDK', async () => {
  const f = fixture();
  delete f.call.inputTracks;
  delete f.call.sendUserActivity;
  delete f.call.sendContextualUpdate;
  const controller = new SessionController(f.deps);
  await controller.start('en');
  controller.mute();
  assert.deepEqual(f.mutes, [true]);
  assert.equal(controller.state.muted, true);
  controller.mute();
  assert.deepEqual(f.mutes, [true, false]);
  await controller.stop();
  assert.equal(f.mutes.at(-1), true);
});
test('half-duplex pauses the tracks while Tsuko speaks and a moment after; a mute keeps them paused', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const plain = fixture();
  const off = new SessionController(plain.deps);
  await off.start('en');
  plain.callbacks.onModeChange?.({ mode: 'speaking' });
  // Off unless chosen: the tracks stay open while the agent speaks.
  assert.equal(plain.tracks[0].enabled, true);
  await off.stop();
  const f = fixture();
  const controller = new SessionController(f.deps);
  await controller.start('en', false, false, true);
  assert.equal(f.tracks[0].enabled, true);
  f.callbacks.onModeChange?.({ mode: 'speaking' });
  assert.equal(f.tracks[0].enabled, false);
  // The SDK's own mute is not used for this, so the person's muted state is untouched.
  assert.deepEqual(f.mutes, []);
  assert.equal(controller.state.muted, false);
  f.callbacks.onModeChange?.({ mode: 'listening' });
  assert.equal(f.tracks[0].enabled, false);
  t.mock.timers.tick(200);
  assert.equal(f.tracks[0].enabled, false);
  t.mock.timers.tick(100);
  assert.equal(f.tracks[0].enabled, true);
  // A new sentence inside the tail keeps the pause going.
  f.callbacks.onModeChange?.({ mode: 'speaking' });
  f.callbacks.onModeChange?.({ mode: 'listening' });
  t.mock.timers.tick(100);
  f.callbacks.onModeChange?.({ mode: 'speaking' });
  t.mock.timers.tick(500);
  assert.equal(f.tracks[0].enabled, false);
  // An explicit mute wins: unmuting while Tsuko speaks leaves the tracks paused, and when she
  // stops they open again only because the person is unmuted by then.
  controller.mute();
  assert.deepEqual(f.mutes, [true]);
  assert.equal(f.tracks[0].enabled, false);
  f.callbacks.onModeChange?.({ mode: 'listening' });
  t.mock.timers.tick(300);
  assert.equal(f.tracks[0].enabled, false);
  f.callbacks.onModeChange?.({ mode: 'speaking' });
  controller.mute();
  assert.deepEqual(f.mutes, [true, false]);
  assert.equal(f.tracks[0].enabled, false);
  f.callbacks.onModeChange?.({ mode: 'listening' });
  t.mock.timers.tick(300);
  assert.equal(f.tracks[0].enabled, true);
  await controller.stop();
  assert.equal(f.tracks[0].enabled, false);
});
test('voice cues stay out of the agent transcript while placeholders and user words stay intact', async () => {
  const f = fixture();
  const controller = new SessionController(f.deps);
  await controller.start('en');
  f.callbacks.onMessage?.({
    role: 'agent',
    source: 'ai',
    event_id: 1,
    message: '[warmly] Right. That holds [chuckles]. Use {audience} and [product name].',
  });
  assert.equal(
    controller.state.lines[0].message,
    'Right. That holds. Use {audience} and [product name].',
  );
  f.callbacks.onMessage?.({
    role: 'user',
    source: 'user',
    event_id: 2,
    message: '[warmly] my own words',
  });
  assert.equal(controller.state.lines[1].message, '[warmly] my own words');
  await controller.stop();
});
test('SDK errors are sanitized and temporary microphone tracks are released', async () => {
  const f = fixture();
  f.deps.connect = async () => {
    throw new Error('secret provider token=123');
  };
  const controller = new SessionController(f.deps);
  await controller.start('en');
  assert.equal(f.stopped, 1);
  assert.ok(!controller.state.error.includes('token=123'));
  assert.equal(controller.state.phase, 'idle');
});
test('orb levels follow input, agent output, mute and session teardown', async () => {
  const f = fixture();
  f.call.getInputVolume = () => 0.32;
  f.call.getOutputVolume = () => 0.61;
  const controller = new SessionController(f.deps);
  assert.equal(controller.audioLevel(), 0);
  await controller.start('en');
  assert.equal(controller.audioLevel(), 0.32);
  f.callbacks.onMessage?.({
    role: 'user',
    source: 'user',
    event_id: 1,
    message: 'A fictional idea',
  });
  assert.equal(controller.state.mode, 'thinking');
  f.callbacks.onModeChange?.({ mode: 'speaking' });
  assert.equal(controller.state.mode, 'speaking');
  assert.equal(controller.audioLevel(), 0.61);
  controller.mute();
  assert.equal(controller.audioLevel(), 0.61);
  f.callbacks.onModeChange?.({ mode: 'listening' });
  assert.equal(controller.audioLevel(), 0);
  controller.mute();
  assert.equal(controller.audioLevel(), 0.32);
  await controller.stop();
  assert.equal(controller.audioLevel(), 0);
});
test('orb bands split the same voice into low, mid and high, and fall silent with it', async () => {
  const f = fixture();
  // 1024 levels from 100 Hz to 8 kHz: the low band ends at index 26 (300 Hz), the mid at 246 (2 kHz).
  const meter = (low: number, mid: number, high: number) =>
    Uint8Array.from({ length: 1024 }, (_, i) => (i < 26 ? low : i < 246 ? mid : high));
  f.call.getInputByteFrequencyData = () => meter(51, 102, 0);
  f.call.getOutputByteFrequencyData = () => meter(255, 51, 102);
  const controller = new SessionController(f.deps);
  const bands = () => [...controller.audioBands()].map(value => Number(value.toFixed(3)));
  assert.deepEqual(bands(), [0, 0, 0]);
  await controller.start('en');
  assert.deepEqual(bands(), [0.2, 0.4, 0]);
  f.callbacks.onModeChange?.({ mode: 'speaking' });
  assert.deepEqual(bands(), [1, 0.2, 0.4]);
  f.callbacks.onModeChange?.({ mode: 'listening' });
  controller.mute();
  assert.deepEqual(bands(), [0, 0, 0]);
  controller.mute();
  await controller.stop();
  assert.deepEqual(bands(), [0, 0, 0]);
});
test('saving is opt-in; opted-in sessions retain more than the old forty-line limit', async () => {
  const f = fixture();
  const saved: any[] = [];
  const controller = new SessionController({
    ...f.deps,
    saveHistory: async body => {
      saved.push(body);
    },
  });
  await controller.start('en');
  f.callbacks.onMessage?.({ role: 'user', source: 'user', event_id: 1, message: 'Not saved' });
  await controller.stop();
  assert.equal(saved.length, 0);
  await controller.start('en', true);
  for (let i = 1; i <= 50; i++)
    f.callbacks.onMessage?.({
      role: 'user',
      source: 'user',
      event_id: i,
      message: `Fictional idea ${i}`,
    });
  await controller.stop();
  assert.equal(saved.length, 1);
  assert.equal(saved[0].lines.length, 50);
  assert.equal(saved[0].complete, true);
  assert.equal(controller.state.lines.length, 0);
  assert.equal(controller.state.history, 'saved');
});

test('rejected or stalled audio shutdown leaves a recoverable screen and forbids an overlapping new call', async () => {
  for (const stalled of [false, true]) {
    const f = fixture();
    f.call.endSession = stalled
      ? () => new Promise<void>(() => {})
      : async () => {
          throw new Error('internal audio failure');
        };
    const controller = new SessionController({ ...f.deps, shutdownTimeoutMs: 15 });
    await controller.start('en');
    await controller.stop();
    assert.equal(controller.state.phase, 'ended');
    // The app shows one persistent notice for this, so no error banner repeats it.
    assert.equal(controller.state.needsReload, true);
    assert.equal(controller.state.error, '');
    assert.equal(f.mutes.at(-1), true);
    controller.reset();
    await controller.start('en');
    assert.equal(f.tokenCalls, 1);
    assert.equal(controller.state.needsReload, true);
    assert.ok(!controller.state.error.includes('internal audio'));
  }
});
test('audio closes and the outcome screen opens while a final transcript save is still pending', async () => {
  const f = fixture();
  const saving = deferred<void>();
  const controller = new SessionController({ ...f.deps, saveHistory: () => saving.promise });
  await controller.start('en', true);
  f.callbacks.onMessage?.({
    role: 'user',
    source: 'user',
    event_id: 1,
    message: 'A public example',
  });
  const stopping = controller.stop();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(controller.state.phase, 'ended');
  assert.equal(controller.state.history, 'saving');
  assert.ok(f.ended >= 1);
  assert.deepEqual(controller.state.lines, []);
  saving.resolve();
  await stopping;
  assert.equal(controller.state.history, 'saved');
});

test('a late save from a failed connection cannot place its old error onto a new session', async () => {
  const f = fixture();
  const saving = deferred<void>();
  let fail = true;
  const controller = new SessionController({
    ...f.deps,
    saveHistory: () => saving.promise,
    connect: async options => {
      if (!fail) return f.call;
      options.onMessage?.({
        role: 'agent',
        source: 'ai',
        event_id: 1,
        message: 'An interrupted greeting',
      });
      throw new Error('handshake failed');
    },
  });
  const first = controller.start('en', true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(controller.state.phase, 'idle');
  fail = false;
  await controller.start('en');
  saving.resolve();
  await first;
  assert.equal(controller.state.phase, 'active');
  assert.equal(controller.state.error, '');
  await controller.stop();
});

function fakeReferee() {
  const lines: string[] = [];
  const finishing = deferred<void>();
  let onMarks!: (marks: Mark[]) => void,
    onLost!: () => void,
    closed = 0,
    url = '';
  const make = (target: string, marks: (marks: Mark[]) => void, lost: () => void): RefereeLink => {
    url = target;
    onMarks = marks;
    onLost = lost;
    return {
      add: line => {
        lines.push(`${line.role}:${line.message}`);
      },
      finish: () => finishing.promise,
      close: () => {
        closed++;
      },
    };
  };
  return {
    make,
    lines,
    finishing,
    mark: (marks: Mark[]) => onMarks(marks),
    lose: () => onLost(),
    get closed() {
      return closed;
    },
    get url() {
      return url;
    },
  };
}
const refereeUrl =
  'wss://api.elevenlabs.io/v1/convai/conversation?agent_id=referee&conversation_signature=fake';
const settle = () => new Promise(resolve => setImmediate(resolve));

test('the four marks come from the referee, which reads every line and gets the last word after the call', async () => {
  const f = fixture();
  const referee = fakeReferee();
  const asked: string[] = [];
  let callbacks!: PartialOptions;
  f.deps.connect = async options => {
    callbacks = options;
    options.onMessage?.({
      role: 'agent',
      source: 'ai',
      event_id: 1,
      message: '[warmly] Hi, I am Tsuko.',
    });
    return f.call;
  };
  const controller = new SessionController({
    ...f.deps,
    referee: referee.make,
    refereeTicket: async id => {
      asked.push(id);
      return refereeUrl;
    },
  });
  await controller.start('en', false, true);
  await settle();
  assert.deepEqual(asked, ['session']);
  assert.equal(controller.state.marking, 'live');
  assert.equal(referee.url, refereeUrl);
  // The greeting that arrived before the call was confirmed still reaches the referee, without voice cues.
  assert.deepEqual(referee.lines, ['agent:Hi, I am Tsuko.']);
  callbacks.onMessage?.({
    role: 'user',
    source: 'user',
    event_id: 2,
    message: 'A fictional bakery newsletter',
  });
  assert.deepEqual(referee.lines, ['agent:Hi, I am Tsuko.', 'user:A fictional bakery newsletter']);
  referee.mark([{ stage: 'goal', summary: 'Free two Friday hours' }]);
  referee.mark([{ stage: 'goal', summary: 'Free two Friday hours' }]);
  referee.mark([
    { stage: 'weak_spot', summary: 'Readers may spot generic copy' },
    { stage: 'goal', summary: 'Free three Friday hours' },
  ]);
  assert.deepEqual(
    controller.state.marks.map(mark => [mark.stage, mark.summary, mark.seq]),
    [
      ['goal', 'Free three Friday hours', 3],
      ['weak_spot', 'Readers may spot generic copy', 2],
    ],
  );
  const stopping = controller.stop();
  await settle();
  // The call ends at once; the referee keeps scoring the last exchange.
  assert.equal(controller.state.phase, 'ended');
  assert.equal(controller.state.marking, 'scoring');
  referee.mark([{ stage: 'experiment', summary: 'Two newsletters drafted, owner times them' }]);
  referee.finishing.resolve();
  await stopping;
  await settle();
  assert.equal(controller.state.marking, 'done');
  assert.deepEqual(
    controller.state.marks.map(mark => mark.stage),
    ['goal', 'weak_spot', 'experiment'],
  );
  // Leaving the result clears the marks.
  controller.reset();
  assert.deepEqual(controller.state.marks, []);
  assert.equal(controller.state.marking, 'off');
});
test('marks are only asked for when they are on, and a missing or lost referee never touches the call', async () => {
  const f = fixture();
  let asked = 0;
  const off = new SessionController({
    ...f.deps,
    refereeTicket: async () => {
      asked++;
      return refereeUrl;
    },
  });
  await off.start('en');
  await settle();
  assert.equal(asked, 0);
  assert.equal(off.state.marking, 'off');
  await off.stop();
  // No referee for this call: the marks say so, the call runs, and the end screen has no score.
  const unavailable = new SessionController({ ...f.deps, refereeTicket: async () => undefined });
  await unavailable.start('en', false, true);
  await settle();
  assert.equal(unavailable.state.marking, 'lost');
  assert.equal(unavailable.state.phase, 'active');
  await unavailable.stop();
  assert.equal(unavailable.state.marking, 'off');
  assert.deepEqual(unavailable.state.marks, []);
  // A referee lost partway keeps its marks for the score.
  const referee = fakeReferee();
  const lost = new SessionController({
    ...f.deps,
    referee: referee.make,
    refereeTicket: async () => refereeUrl,
  });
  await lost.start('en', false, true);
  await settle();
  referee.mark([{ stage: 'goal', summary: 'Free two Friday hours' }]);
  referee.lose();
  assert.equal(lost.state.marking, 'lost');
  assert.equal(lost.state.phase, 'active');
  await lost.stop();
  assert.equal(lost.state.marking, 'lost');
  assert.equal(lost.state.marks.length, 1);
  assert.equal(referee.closed, 1);
  // A new call closes the old referee and starts with no marks.
  lost.reset();
  await lost.start('en', false, true);
  await settle();
  assert.deepEqual(lost.state.marks, []);
  assert.ok(referee.closed >= 1);
  await lost.stop();
});
test('a referee that arrives after the call ended is never opened', async () => {
  const f = fixture();
  const referee = fakeReferee();
  const ticket = deferred<string | undefined>();
  const controller = new SessionController({
    ...f.deps,
    referee: referee.make,
    refereeTicket: () => ticket.promise,
  });
  await controller.start('en', false, true);
  await controller.stop();
  ticket.resolve(refereeUrl);
  await settle();
  assert.equal(referee.url, '');
  assert.equal(controller.state.marking, 'off');
  assert.deepEqual(controller.state.marks, []);
});
