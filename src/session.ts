import type { PartialOptions } from '@elevenlabs/client';
import { api, ApiError, type Ticket } from './api';
import { CONSENT_VERSION } from './consent';
import { HistoryRecorder, type SaveState } from './history-recorder';
import type { HistoryInput, HistoryLine } from './history-types';
import { CALL_MINUTES, CALL_SECONDS, CONNECT_SECONDS, READY_SECONDS, spell } from './limits';
import { connectVoiceWidget, loadVoiceWidget } from './voice-widget';
import { prepareVoiceAudio, speakerOutputId } from './audio-output';
import { preferSpeaker } from './native';
import { Referee, type Mark, type RefereeLink } from './referee';
// Voice cues such as [warmly] stay out of the captions, the saved history and the referee.
import { withoutVoiceCues } from './voice-cues';

export type SessionState = {
  phase: 'idle' | 'connecting' | 'active' | 'ending' | 'ended';
  mode: 'listening' | 'thinking' | 'speaking';
  muted: boolean;
  sharp: boolean;
  seconds: number;
  lines: HistoryLine[];
  error: string;
  /** The voice widget's own reason a call failed to start, shown under the error's details. */
  errorDetail: string;
  /** Why the call ended, for the page after it. */
  endMessage: string;
  sessionId: string | null;
  history: SaveState;
  widgetReady: boolean;
  needsReload: boolean;
  // The four marks lit by the referee, in the order reached. seq orders every new or changed mark.
  marks: (Mark & { seq: number })[];
  marking: 'off' | 'live' | 'scoring' | 'done' | 'lost';
};
export type VoiceCall = {
  endSession(): Promise<void>;
  setMicMuted(value: boolean): void;
  sendUserMessage(value: string): void;
  /** The microphone tracks the widget captures from, so they can be paused at their source. */
  inputTracks?(): { enabled: boolean }[];
  /** Tells the agent the user is still there, which holds its turn a little longer. */
  sendUserActivity?(): void;
  /** Gives the agent something to know without asking it to answer. */
  sendContextualUpdate?(text: string): void;
  getInputVolume?(): number;
  getOutputVolume?(): number;
  /** The voice band, 100 Hz to 8 kHz in equal steps, as levels from 0 to 255 (the SDK's meter). */
  getInputByteFrequencyData?(): Uint8Array | undefined;
  getOutputByteFrequencyData?(): Uint8Array | undefined;
  /** Moves Tsuko's voice to another output device, such as the loudspeaker. The browser may refuse. */
  changeOutputDevice?(options: { outputDeviceId: string }): Promise<void> | void;
};
type Dependencies = {
  permission(): Promise<MediaStream>;
  /** Loads the voice widget before a ticket is asked for, so a widget that fails never holds a place. */
  widget?(): Promise<void>;
  ticket(signal: AbortSignal): Promise<Ticket>;
  /** Tells the server the call connected, which counts it, or that it was abandoned before it did. */
  report(sessionId: string, status: 'started' | 'cancelled'): Promise<unknown>;
  connect(
    options: PartialOptions,
    signal?: AbortSignal,
    ready?: () => void,
    starting?: () => void,
    registered?: (call: VoiceCall) => void,
  ): Promise<VoiceCall>;
  now(): number;
  saveHistory?(body: HistoryInput): Promise<unknown>;
  shutdownTimeoutMs?: number;
  refereeTicket?(sessionId: string): Promise<string | undefined>;
  referee?(url: string, onMarks: (marks: Mark[]) => void, onLost: () => void): RefereeLink;
  /** Asks the device for the loudspeaker while the call runs (on) and gives it back after (off). */
  audioRoute?(on: boolean): Promise<void>;
};
/** The widget's reason for a failed start, such as a microphone or audio error, kept short. */
const reasonOf = (context: unknown) => {
  const reason = (context as { reason?: unknown } | undefined)?.reason;
  return typeof reason === 'string' ? reason.slice(0, 300) : '';
};
const initial = (): SessionState => ({
  phase: 'idle',
  mode: 'listening',
  muted: false,
  sharp: false,
  seconds: CALL_SECONDS,
  lines: [],
  error: '',
  errorDetail: '',
  endMessage: '',
  sessionId: null,
  history: 'off',
  widgetReady: false,
  needsReload: false,
  marks: [],
  marking: 'off',
});
const defaults: Dependencies = {
  permission: () =>
    navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
      video: false,
    }),
  // A call starts only from the consent step, so its ticket names that step's version.
  ticket: signal => api<Ticket>('session', { consentVersion: CONSENT_VERSION }, signal),
  report: (sessionId, status) =>
    api('session', { sessionId, status }, AbortSignal.timeout(8000), 'PATCH'),
  // A server without the referee answers with an error, and that call simply has no marks.
  refereeTicket: sessionId =>
    api<{ refereeUrl?: unknown }>('referee', { sessionId }).then(
      reply => (typeof reply.refereeUrl === 'string' ? reply.refereeUrl : undefined),
      () => undefined,
    ),
  widget: loadVoiceWidget,
  connect: connectVoiceWidget,
  now: () => performance.now(),
  audioRoute: preferSpeaker,
};

// The meter's low band ends at 300 Hz and its mid band at 2 kHz, as fractions of its span.
const BAND_EDGES = [300, 2000].map(hz => (hz - 100) / 7900);
// How long a call may take to connect, and to wait on the ready screen for Call Tsuko.
const CONNECTING_MS = CONNECT_SECONDS * 1000;
const READY_MS = READY_SECONDS * 1000;
const CONNECTION_TIMED_OUT = 'The connection timed out, so nothing was counted. Please try again.';
// The agent starts a turn of its own after 7 s of silence, which a muted person reads as it hearing
// something. While muted, the app tells it the user is still there this often (the SDK sends at
// most one such message a second) and says in words why nothing is coming.
const HOLD_MS = 3000;
const MUTED_NOTE = 'The user muted their microphone and cannot be heard until they unmute.';
const UNMUTED_NOTE = 'The user unmuted their microphone.';
// With half-duplex on, the microphone stays paused this long after Tsuko stops speaking, so the
// end of its last word, still coming from the speaker, is not taken for the user.
const GUARD_TAIL_MS = 250;
// How long the device list may take to name the loudspeaker before the call goes on without it.
const SPEAKER_LOOKUP_MS = 500;
/** The voice widget didn't load, before any ticket was issued. */
class WidgetUnavailable extends Error {}

export class SessionController {
  state = initial();
  private listeners = new Set<() => void>();
  private run = 0;
  private call?: VoiceCall;
  private pending?: Promise<VoiceCall>;
  private permissionStream?: MediaStream;
  private restoreAudio?: () => void;
  /** Whether the device was asked for the loudspeaker, so the call gives it back exactly when it was. */
  private routed = false;
  private abort?: AbortController;
  private timer?: ReturnType<typeof setInterval>;
  private timeout?: ReturnType<typeof setTimeout>;
  private started = false;
  private holdTimer?: ReturnType<typeof setInterval>;
  private halfDuplex = false;
  private guarding = false;
  private guardTimer?: ReturnType<typeof setTimeout>;
  private recorder?: HistoryRecorder;
  private referee?: RefereeLink;
  private markCount = 0;
  constructor(private deps: Dependencies = defaults) {}
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  snapshot = () => this.state;
  audioLevel = () =>
    this.state.phase !== 'active'
      ? 0
      : this.state.mode === 'speaking'
        ? (this.call?.getOutputVolume?.() ?? 0)
        : this.state.muted
          ? 0
          : (this.call?.getInputVolume?.() ?? 0);
  private bands = new Float32Array(3);
  /**
   * The same voice as audioLevel in three bands, low (to 300 Hz), mid (to 2 kHz) and high (to
   * 8 kHz), each the mean of the meter over its band, so in audioLevel's units. Silent outside a call.
   */
  audioBands = () => {
    const bands = this.bands.fill(0);
    if (this.state.phase !== 'active') return bands;
    const levels =
      this.state.mode === 'speaking'
        ? this.call?.getOutputByteFrequencyData?.()
        : this.state.muted
          ? undefined
          : this.call?.getInputByteFrequencyData?.();
    if (!levels?.length) return bands;
    const edges = [0, ...BAND_EDGES.map(edge => Math.round(edge * levels.length)), levels.length];
    for (let band = 0; band < 3; band++) {
      let sum = 0;
      for (let i = edges[band]; i < edges[band + 1]; i++) sum += levels[i];
      bands[band] = sum / Math.max(1, edges[band + 1] - edges[band]) / 255;
    }
    return bands;
  };
  private update(patch: Partial<SessionState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach(fn => fn());
  }
  private releasePermission() {
    this.permissionStream?.getTracks().forEach(track => track.stop());
    this.permissionStream = undefined;
  }

  /** Ends this run of the call with a message if it is still waiting when the time runs out. */
  private expireAfter(run: number, ms: number, message: string) {
    clearTimeout(this.timeout);
    this.timeout = setTimeout(() => {
      if (run === this.run) void this.stop(message, false);
    }, ms);
  }

  /**
   * Starts a call. With halfDuplex on, the microphone is paused while Tsuko speaks, for a phone
   * speaker whose sound comes back into the microphone as if the person had spoken.
   */
  async start(language: 'en' | 'nl', saveText = false, marks = false, halfDuplex = false) {
    if (['connecting', 'active', 'ending'].includes(this.state.phase)) return;
    // A call that never confirmed it closed may still hold the microphone; the app says so.
    if (this.state.needsReload) return;
    const run = ++this.run;
    this.started = false;
    this.halfDuplex = halfDuplex;
    this.guarding = false;
    this.recorder = undefined;
    this.dropReferee();
    this.state = initial();
    this.update({ phase: 'connecting' });
    this.abort = new AbortController();
    this.expireAfter(run, CONNECTING_MS, CONNECTION_TIMED_OUT);
    try {
      this.restoreAudio = prepareVoiceAudio();
      // The widget loads while the browser asks for the microphone.
      const widget = this.deps.widget?.().then(
        () => true,
        () => false,
      );
      const stream = await this.deps.permission();
      if (run !== this.run) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      this.permissionStream = stream;
      // iOS has granted the microphone, so asking for the loudspeaker now can't raise a second prompt.
      this.routed = true;
      this.route(true);
      // Safari on an iPhone may still send the call to the earpiece; naming the loudspeaker as
      // the output device is what moves it (audio-output.ts). That happens once per call, as
      // soon as the widget has a conversation, so the greeting already comes from the
      // loudspeaker; a browser that refuses the device leaves the call on its own route.
      const outputDeviceId = await this.speakerOutput();
      let outputChosen = false;
      const chooseOutput = (call: VoiceCall) => {
        if (outputChosen || !outputDeviceId) return;
        outputChosen = true;
        void Promise.resolve()
          .then(() => call.changeOutputDevice?.({ outputDeviceId }))
          .catch(() => undefined);
      };
      if (widget && !(await widget)) throw new WidgetUnavailable();
      if (run !== this.run) return;
      const ticket = await this.deps.ticket(this.abort.signal);
      if (run !== this.run) return;
      if (!ticket.signedUrl || ticket.maxDurationSeconds !== CALL_SECONDS)
        throw new Error('The voice connection returned an unexpected response.');
      // iOS must not have two microphone captures open when the widget starts.
      this.releasePermission();
      this.update({ sessionId: ticket.sessionId });
      if (saveText) {
        const recorder = new HistoryRecorder(
          ticket.sessionId,
          language,
          history => {
            if (this.recorder === recorder) this.update({ history });
          },
          this.deps.saveHistory,
        );
        this.recorder = recorder;
        this.update({ history: 'waiting' });
      }
      this.pending = this.deps.connect(
        {
          signedUrl: ticket.signedUrl,
          connectionType: 'websocket',
          textOnly: false,
          preferHeadphonesForIosDevices: false,
          overrides: { agent: { language } },
          useWakeLock: true,
          onMessage: event => {
            if (run !== this.run) return;
            const id = `${event.role}:${event.event_id}`;
            const line = {
              id,
              role: event.role,
              message: event.role === 'agent' ? withoutVoiceCues(event.message) : event.message,
            };
            const existing = this.state.lines.some(item => item.id === id);
            const lines = existing
              ? this.state.lines.map(item => (item.id === id ? line : item))
              : [...this.state.lines, line];
            this.recorder?.record(lines);
            this.update({
              lines,
              ...(event.role === 'user' ? { mode: 'thinking' as const } : {}),
            });
            this.referee?.add(line);
          },
          onModeChange: ({ mode }) => {
            if (run !== this.run) return;
            this.update({ mode });
            this.guard(mode);
          },
          onDisconnect: details => {
            if (run === this.run)
              void this.stop(
                details.reason === 'error'
                  ? 'The connection ended. No automatic retry was made.'
                  : 'Your conversation has ended.',
                details.reason !== 'error',
              );
          },
          onError: (_message, context) => {
            if (run === this.run)
              void this.stop(
                'The voice connection was interrupted. No automatic retry was made.',
                false,
                reasonOf(context),
              );
          },
        },
        this.abort.signal,
        () => {
          if (run !== this.run) return;
          this.update({ widgetReady: true });
          this.expireAfter(
            run,
            READY_MS,
            'The call wasn’t started in time, so nothing was counted. You can start again.',
          );
        },
        () => {
          if (run !== this.run) return;
          this.update({ widgetReady: false });
          this.expireAfter(run, CONNECTING_MS, CONNECTION_TIMED_OUT);
        },
        call => {
          if (run !== this.run) {
            void call.endSession().catch(() => undefined);
            return;
          }
          this.call = call;
          chooseOutput(call);
        },
      );
      const call = await this.pending;
      if (run !== this.run) {
        await call.endSession().catch(() => undefined);
        return;
      }
      this.call = call;
      this.pending = undefined;
      chooseOutput(call);
      this.releasePermission();
      clearTimeout(this.timeout);
      this.started = true;
      // Tsuko's greeting may have begun before the call was handed over.
      this.applyTracks(call);
      const end = this.deps.now() + CALL_SECONDS * 1000;
      this.update({ phase: 'active' });
      void this.confirmStart(ticket.sessionId);
      if (marks) void this.requestReferee(run, ticket.sessionId);
      this.timer = setInterval(() => {
        const seconds = Math.max(0, Math.ceil((end - this.deps.now()) / 1000));
        this.update({ seconds });
        if (!seconds) void this.stop(`Your ${spell(CALL_MINUTES)} minutes are complete.`);
      }, 1000);
    } catch (error) {
      if (run !== this.run) return;
      const message =
        error instanceof Error && error.name === 'NotAllowedError'
          ? 'Microphone access is needed for voice. Allow it in Safari’s website settings, then try again.'
          : error instanceof ApiError
            ? error.message
            : error instanceof WidgetUnavailable
              ? 'Tsuko’s voice couldn’t load. Check your connection, or try an up-to-date browser.'
              : 'Tsuko couldn’t connect, so nothing was counted. Please try again.';
      await this.stop(message, false);
      if (this.run === run + 1 && !this.state.needsReload) this.update({ error: message });
    }
  }

  async stop(message = 'You ended the conversation.', complete = true, detail = '') {
    if (!['connecting', 'active'].includes(this.state.phase)) return;
    ++this.run;
    this.abort?.abort();
    clearInterval(this.timer);
    clearTimeout(this.timeout);
    clearInterval(this.holdTimer);
    this.holdTimer = undefined;
    clearTimeout(this.guardTimer);
    this.releasePermission();
    const call = this.call;
    this.call = undefined;
    const pending = this.pending;
    this.pending = undefined;
    const hadStarted = this.started;
    // A call that never connected gives its place back now rather than when it lapses.
    if (!hadStarted && this.state.sessionId)
      void this.deps.report(this.state.sessionId, 'cancelled').catch(() => undefined);
    const saving = this.recorder?.close(complete && hadStarted);
    this.settleReferee(hadStarted);
    this.update({ phase: 'ending', lines: [], muted: true, endMessage: message });
    // Silence the microphone immediately; release all calls even if one teardown rejects.
    try {
      if (call) this.silence(call, true);
    } catch {
      /* endSession is still attempted below. */
    }
    const closing = Promise.allSettled([
      Promise.resolve().then(() => call?.endSession()),
      pending
        ? pending.then(
            value => (value === call ? undefined : value.endSession()),
            () => undefined,
          )
        : Promise.resolve(),
    ]).then(results => results.every(result => result.status === 'fulfilled'));
    let shutdownTimer: ReturnType<typeof setTimeout> | undefined;
    let closed = false;
    try {
      closed = await Promise.race([
        closing,
        new Promise<boolean>(resolve => {
          shutdownTimer = setTimeout(() => resolve(false), this.deps.shutdownTimeoutMs ?? 5000);
        }),
      ]);
    } finally {
      clearTimeout(shutdownTimer);
      this.restoreAudio?.();
      this.restoreAudio = undefined;
      if (this.routed) {
        this.routed = false;
        this.route(false);
      }
      this.update({
        phase: hadStarted ? 'ended' : 'idle',
        lines: [],
        endMessage: message,
        needsReload: !closed,
        error: hadStarted || message === 'Connection cancelled.' ? '' : message,
        errorDetail: hadStarted ? '' : detail,
      });
      // Text saving must not delay releasing the microphone or showing that the call ended.
      await saving;
    }
  }

  /** The loudspeaker's device id for the widget's output, or nothing once the lookup has taken too long. */
  private speakerOutput() {
    let timer: ReturnType<typeof setTimeout> | undefined;
    return Promise.race([
      speakerOutputId(),
      new Promise<undefined>(resolve => {
        timer = setTimeout(() => resolve(undefined), SPEAKER_LOOKUP_MS);
      }),
    ]).finally(() => clearTimeout(timer));
  }

  /** The loudspeaker is asked for and given back in the background: a slow or missing plugin never holds or fails the call. */
  private route(on: boolean) {
    void Promise.resolve()
      .then(() => this.deps.audioRoute?.(on))
      .catch(() => undefined);
  }

  mute() {
    if (this.state.phase !== 'active' || !this.call) return;
    const muted = !this.state.muted;
    this.update({ muted });
    this.silence(this.call, muted);
    this.hold(muted);
  }
  /**
   * Mutes or unmutes twice over: through the SDK, which then sends silence in place of the sound,
   * and at the microphone tracks themselves, which then give the SDK silence to begin with. Either
   * alone keeps the person unheard; together they also cover a browser whose message to the SDK's
   * audio worklet goes astray. The tracks stay paused while half-duplex holds them.
   */
  private silence(call: VoiceCall, muted: boolean) {
    call.setMicMuted(muted);
    this.applyTracks(call);
  }
  /** The tracks carry sound only when the person is unmuted and Tsuko is not speaking (half-duplex). */
  private applyTracks(call: VoiceCall) {
    const open = !this.state.muted && !this.guarding;
    for (const track of call.inputTracks?.() ?? []) track.enabled = open;
  }
  /**
   * A muted person is silent on purpose, so the agent is told so and its turn is held for as long
   * as the mute lasts; otherwise it fills the silence after a few seconds, which sounds like it
   * heard something. Both messages are best effort; the microphone is silent either way.
   */
  private hold(muted: boolean) {
    clearInterval(this.holdTimer);
    this.holdTimer = undefined;
    const call = this.call;
    if (!call) return;
    // The note in words is best effort on its own: a note that doesn't reach the agent must not
    // cost the hold, which is what keeps it quiet.
    try {
      call.sendContextualUpdate?.(muted ? MUTED_NOTE : UNMUTED_NOTE);
    } catch {
      /* A message that doesn't reach the agent changes nothing about the mute. */
    }
    if (!muted) return;
    const nudge = () => {
      try {
        this.call?.sendUserActivity?.();
      } catch {
        /* The next tick tries again. */
      }
    };
    nudge();
    this.holdTimer = setInterval(nudge, HOLD_MS);
  }
  /**
   * Half-duplex: while Tsuko speaks, and a moment after, the microphone tracks are paused at
   * their source, so its voice from a phone speaker can't come back as the user's and cut it off.
   * The SDK's own mute is left alone, so the muted state the person sees stays theirs. While it
   * is on the person can't cut in; that is the trade, and it is off unless they choose it.
   */
  private guard(mode: SessionState['mode']) {
    if (!this.halfDuplex) return;
    clearTimeout(this.guardTimer);
    if (mode === 'speaking') {
      this.guarding = true;
      if (this.call) this.applyTracks(this.call);
    } else if (this.guarding) {
      this.guardTimer = setTimeout(() => {
        this.guarding = false;
        if (this.call && this.state.phase === 'active') this.applyTracks(this.call);
      }, GUARD_TAIL_MS);
    }
  }
  sharp(enabled: boolean) {
    if (this.state.phase !== 'active' || !this.call) return;
    this.call.sendUserMessage(
      enabled
        ? 'I opt in to Sharp mode: a brief, dry roast of my idea, never personal insults. Keep the coaching useful.'
        : 'Turn Sharp mode off. Continue respectful, direct coaching with no roasting.',
    );
    this.update({ sharp: enabled });
  }
  reset() {
    if (!['active', 'connecting', 'ending'].includes(this.state.phase)) {
      this.recorder = undefined;
      this.dropReferee();
      const needsReload = this.state.needsReload;
      this.state = initial();
      this.update({ needsReload });
    }
  }

  /** Marks show from the start of the call; if the referee can't be reached they stay off for this call. */
  /** Counts the call on the server. A few tries, a little apart; the call goes on either way. */
  private async confirmStart(sessionId: string) {
    for (let tries = 1; tries <= 3; tries++) {
      try {
        await this.deps.report(sessionId, 'started');
        return;
      } catch {
        if (tries < 3) await new Promise(resolve => setTimeout(resolve, 2000 * tries));
      }
    }
  }

  private async requestReferee(run: number, sessionId: string) {
    this.update({ marking: 'live' });
    const url = await (this.deps.refereeTicket ?? defaults.refereeTicket!)(sessionId).catch(
      () => undefined,
    );
    if (run !== this.run || this.state.phase !== 'active') return;
    if (url) this.openReferee(url);
    else this.update({ marking: 'lost' });
  }
  private openReferee(url: string) {
    const make =
      this.deps.referee ?? ((target, onMarks, onLost) => new Referee(target, onMarks, onLost));
    let referee: RefereeLink | undefined;
    try {
      referee = make(
        url,
        marks => {
          if (this.referee === referee) this.mark(marks);
        },
        () => {
          if (this.referee === referee && this.state.marking === 'live')
            this.update({ marking: 'lost' });
        },
      );
    } catch {
      this.update({ marking: 'lost' });
      return;
    }
    this.referee = referee;
    this.update({ marking: 'live' });
    // The greeting may have arrived before the call was confirmed.
    for (const line of this.state.lines) referee.add(line);
  }
  private mark(found: Mark[]) {
    const marks = [...this.state.marks];
    for (const mark of found) {
      const index = marks.findIndex(item => item.stage === mark.stage);
      if (index >= 0 && marks[index].summary === mark.summary) continue;
      const next = { ...mark, seq: ++this.markCount };
      if (index >= 0) marks[index] = next;
      else marks.push(next);
    }
    if (marks.some((mark, index) => mark !== this.state.marks[index])) this.update({ marks });
  }
  /** After a call, the referee gets a few seconds to judge the last exchange; ending the call never waits for it. */
  private settleReferee(hadStarted: boolean) {
    const referee = this.referee;
    const live = referee && this.state.marking === 'live';
    // A call that never started, or lost its referee before any mark, shows no score.
    if (!hadStarted || (!live && !this.state.marks.length)) {
      this.dropReferee();
      if (this.state.marking !== 'off') this.update({ marks: [], marking: 'off' });
      return;
    }
    // A referee lost partway keeps the marks it gave; the score says it may be incomplete.
    if (!live) {
      this.dropReferee();
      return;
    }
    this.update({ marking: 'scoring' });
    void referee.finish().then(() => {
      if (this.referee === referee) {
        this.referee = undefined;
        this.update({ marking: 'done' });
      }
    });
  }
  private dropReferee() {
    this.referee?.close();
    this.referee = undefined;
  }
}
