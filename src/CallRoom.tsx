import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from 'react';
import type { SessionState } from './session';
import type { Mark } from './referee';
import { Icon } from './Icon';
import { typeset } from './typeset';
import { MarksTrack } from './Marks';
import { Orb, type OrbState } from './Orb';
import { HISTORY_DAYS } from './history-types';
import { CALL_SECONDS } from './limits';
import { MuteButton, Presence, SharpSwitch, Words } from './CallParts';

type CallRoomProps = {
  session: SessionState;
  orbState: OrbState;
  stateLabel: string;
  level: () => number;
  /** The same voice in three bands, for the orb. */
  bands: () => ArrayLike<number> | undefined;
  /** Each increase lights the orb: the call has just connected. */
  ignite: number;
  /** The call has ended: the orb exhales into a line of light and the room clears around it. */
  closing: boolean;
  accent: { count: number; tone: 'sharp' | 'mark' };
  /** The mark just reached, for its few seconds in the line under the marks. */
  latestMark: Mark | null;
  /** The chosen starting line, until the person first speaks. */
  cue: string | null;
  onCancel: () => void;
  onEnd: () => void;
  onMute: () => void;
  onSharp: () => void;
  onTranscript: () => void;
};

const clock = (seconds: number) =>
  `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
// A long reply scrolls inside its card; a fade at either edge says there is more that way.
const fadeWhenLonger = (element: HTMLElement | null) => {
  if (!element) return;
  element.classList.toggle(
    'has-more',
    element.scrollTop + element.clientHeight < element.scrollHeight - 2,
  );
  element.classList.toggle('has-earlier', element.scrollTop > 2);
};

// How long the talking room takes to fade when the call closes (motion.css), before the closing
// words rise in the title's place.
const CLEAR_MS = 280;
// Tsuko speaks about 14 characters a second.
const CHARACTERS_PER_SECOND = 14;

/**
 * A reply arrives whole but is spoken over several seconds, so its card scrolls along with the
 * voice: the line being said stays in view. The clock runs only while Tsuko is speaking, steps a
 * line at a time with reduced motion, and stops for good once the person touches the card.
 */
function useFollowSpeech(id: string | undefined, text: string | null, speaking: boolean) {
  const element = useRef<HTMLParagraphElement | null>(null);
  const speakingNow = useRef(speaking);
  speakingNow.current = speaking;
  useEffect(() => {
    const box = element.current;
    if (!box || !text) return;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const duration = text.length / CHARACTERS_PER_SECOND;
    let spoken = 0,
      last = performance.now(),
      frame = 0,
      held = false;
    const hold = () => {
      held = true;
    };
    box.addEventListener('pointerdown', hold);
    box.addEventListener('wheel', hold, { passive: true });
    box.addEventListener('touchstart', hold, { passive: true });
    const follow = (now: number) => {
      const step = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (speakingNow.current) spoken += step;
      const room = box.scrollHeight - box.clientHeight;
      if (!held && room > 0) {
        // Keep the line being said a little past the middle of the card.
        const said = Math.min(1, spoken / duration) * box.scrollHeight;
        const target = Math.max(0, Math.min(room, said - 0.6 * box.clientHeight));
        if (reduced) {
          const line = parseFloat(getComputedStyle(box).lineHeight) || 24;
          box.scrollTop = Math.floor(target / line) * line;
        } else {
          // Ease towards the line, at least a pixel a frame: smaller steps round away.
          const gap = target - box.scrollTop;
          const move = gap * (1 - Math.exp(-step / 0.3));
          box.scrollTop += Math.abs(gap) < 1 ? gap : Math.sign(gap) * Math.max(1, Math.abs(move));
        }
      }
      if (!held && spoken < duration + 1) frame = requestAnimationFrame(follow);
    };
    frame = requestAnimationFrame(follow);
    return () => {
      cancelAnimationFrame(frame);
      box.removeEventListener('pointerdown', hold);
      box.removeEventListener('wheel', hold);
      box.removeEventListener('touchstart', hold);
    };
    // A new reply restarts the clock; its text never changes under the same id.
  }, [id]);
  return useCallback((box: HTMLParagraphElement | null) => {
    element.current = box;
    fadeWhenLonger(box);
  }, []);
}

const restingBottom = (element: HTMLElement) => {
  let bottom = element.offsetHeight;
  for (let node: Element | null = element; node instanceof HTMLElement; node = node.offsetParent)
    bottom += node.offsetTop;
  return bottom;
};
/**
 * Whether the screen's content runs under the floating controls on this window, so that the page
 * fades out under them. Measured, not guessed: it depends on the opening line and the window.
 */
function useCrowded(watching: boolean) {
  const room = useRef<HTMLElement>(null);
  const [crowded, setCrowded] = useState(false);
  useEffect(() => {
    const section = room.current;
    if (!watching || !section) return;
    const measure = () => {
      const parts = section.querySelectorAll<HTMLElement>('.session-center > *');
      const dock = section.querySelector<HTMLElement>('.session-controls');
      // Offsets give where things rest once their entrance has played, in the unscrolled page;
      // the dock is fixed, so its offset is from the top of the window.
      setCrowded(Boolean(dock && Math.max(...Array.from(parts, restingBottom)) > dock.offsetTop));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(section);
    addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      removeEventListener('resize', measure);
    };
  }, [watching]);
  return [room, watching && crowded] as const;
}

/**
 * The height the opening line takes in Tsuko's card while it shows, as --cue-space on the room, so
 * the orb gives way by exactly that (theme.css): the line's length and the window decide how many
 * lines it wraps to.
 */
function useCueSpace(room: RefObject<HTMLElement | null>, shown: boolean) {
  useLayoutEffect(() => {
    const section = room.current;
    const line = section?.querySelector<HTMLElement>('.live-cue');
    if (!shown || !section || !line) return;
    const measure = () =>
      section.style.setProperty(
        '--cue-space',
        `${line.offsetHeight && line.offsetHeight + parseFloat(getComputedStyle(line).marginTop)}px`,
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(line);
    return () => {
      observer.disconnect();
      section.style.removeProperty('--cue-space');
    };
  }, [room, shown]);
}

/** The live call: connecting, talking and closing, with the orb, Tsuko's latest words and the call controls. */
export function CallRoom({
  session,
  orbState,
  stateLabel,
  level,
  bands,
  ignite,
  closing,
  accent,
  latestMark,
  cue,
  onCancel,
  onEnd,
  onMute,
  onSharp,
  onTranscript,
}: CallRoomProps) {
  const [cleared, setCleared] = useState(false);
  useEffect(() => {
    if (!closing) {
      setCleared(false);
      return;
    }
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timer = setTimeout(() => setCleared(true), reduced ? 0 : CLEAR_MS);
    return () => clearTimeout(timer);
  }, [closing]);
  const connecting = session.phase === 'connecting',
    active = session.phase === 'active',
    ending = session.phase === 'ending' || closing,
    // The talking room stays mounted while the call closes, so its parts fade out without moving
    // the orb (its size depends on them, theme.css); the closing words come in once they've gone.
    talking = active || closing,
    clearing = active || (closing && !cleared);
  // Closing clears the transcript and the opening line at once; both stay on screen as they leave.
  const latestWords = session.lines.at(-1);
  const keptWords = useRef(latestWords);
  if (latestWords) keptWords.current = latestWords;
  const lastWords = closing ? keptWords.current : latestWords;
  const keptCue = useRef(cue);
  if (!closing) keptCue.current = cue;
  const shownCue = closing ? keptCue.current : cue;
  const [room, crowded] = useCrowded(connecting);
  useCueSpace(room, talking && Boolean(shownCue));
  const wordsRef = useFollowSpeech(
    lastWords?.id,
    lastWords?.role === 'agent' ? lastWords.message : null,
    orbState === 'speaking',
  );
  const presence = connecting
    ? session.widgetReady
      ? 'Ready to connect'
      : 'Opening your conversation'
    : ending
      ? 'Closing your conversation'
      : stateLabel;
  const title = connecting
    ? session.widgetReady
      ? 'Your room is ready.'
      : 'A moment to connect.'
    : clearing
      ? 'A different perspective.'
      : 'Until your next idea.';
  const hint = connecting
    ? session.widgetReady
      ? 'Tap Call Tsuko below. Tsuko says hello first, then it’s your turn.'
      : 'Preparing your private voice connection…'
    : clearing
      ? 'Speak naturally. You can interrupt Tsuko.'
      : 'Releasing your microphone…';
  const saving =
    session.history === 'off'
      ? 'Text history is off.'
      : session.history === 'error'
        ? 'Saving text failed. Earlier autosaves may be available.'
        : `Text history is on · ${HISTORY_DAYS}\u00a0days.`;

  return (
    <section
      className={`session-layout voice-room${crowded ? ' is-crowded' : ''}${closing ? ' is-closing' : ''}`}
      ref={room}
    >
      <div className="session-heading" inert={closing}>
        {talking && <SharpSwitch on={session.sharp} onToggle={onSharp} />}
        <span
          className="session-time"
          style={
            {
              '--progress': Math.max(0, Math.min(1, 1 - session.seconds / CALL_SECONDS)),
            } as CSSProperties
          }
        >
          {clock(session.seconds)}
        </span>
        {talking && (
          <button className="bar-button" aria-label="View live transcript" onClick={onTranscript}>
            <Icon name="history" size={16} />
            Transcript
          </button>
        )}
      </div>
      {talking && session.marking !== 'off' && (
        <MarksTrack marks={session.marks} latest={latestMark} paused={session.marking === 'lost'} />
      )}
      <div className="session-center">
        <Orb
          state={orbState}
          level={level}
          bands={bands}
          ignite={ignite}
          closing={closing}
          accent={accent.count}
          accentTone={accent.tone}
        />
        <Presence state={orbState} label={presence} />
        {/* During the call Tsuko's words take the title's place; screen readers still find it. */}
        <h1 className={clearing ? 'session-title visually-hidden' : 'session-title'}>
          <Words key={title} text={title} />
        </h1>
        <p key={hint}>{hint}</p>
        <div
          id="tsuko-voice-widget"
          className={`voice-widget ${talking ? 'is-connected' : ''}`}
          role="group"
          aria-hidden={active}
          aria-label="Tsuko voice conversation"
        />
        {connecting && cue && (
          <div className="call-cue">
            <span className="eyebrow">Your opening line</span>
            <p>“{cue}”</p>
          </div>
        )}
        {talking && (
          <div className="live-words" aria-live="polite" inert={closing}>
            <span>{lastWords?.role === 'user' ? 'You' : 'Tsuko'}</span>
            <p
              key={lastWords?.id}
              ref={wordsRef}
              onScroll={event => fadeWhenLonger(event.currentTarget)}
            >
              {lastWords
                ? typeset(lastWords.message)
                : 'Tsuko says hello first. Then it’s your turn.'}
            </p>
            {shownCue && (
              <div className="live-cue">
                <span>Your opening line</span>“{shownCue}”
              </div>
            )}
          </div>
        )}
      </div>
      <div className="session-bottom">
        {connecting && (
          <div className="session-controls">
            <button className="secondary-button" onClick={onCancel}>
              Cancel
            </button>
          </div>
        )}
        {talking && (
          <div className="session-controls" inert={closing}>
            <MuteButton muted={session.muted} onToggle={onMute} />
            <button className="primary-button" onClick={onEnd}>
              <Icon name="end" />
              End conversation
            </button>
          </div>
        )}
        <p className="small session-footnote">{`Fictional or public examples only. ${saving} Leaving the app ends the session.`}</p>
      </div>
    </section>
  );
}
