import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import type { OrbState } from './Orb';
import {
  demoChapter,
  demoChapters,
  demoLength,
  demoLevel,
  demoLines,
  demoMoment,
  demoState,
  type DemoWord,
} from './demo-script';

/** A silent, clearly labelled replay of the narrated film's example session. Never opens audio or a network connection. */
export function usePreviewSequence(active: boolean, suspended = false) {
  const [playing, setPlaying] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const clock = useRef(0),
    tickedAt = useRef(0);
  useEffect(() => {
    if (!active) {
      setPlaying(false);
      setElapsed(0);
      clock.current = 0;
      return;
    }
    setPlaying(!matchMedia('(prefers-reduced-motion: reduce)').matches);
  }, [active]);
  useEffect(() => {
    if (suspended) setPlaying(false);
  }, [suspended]);
  useEffect(() => {
    if (!active || !playing || suspended) return;
    let previous = performance.now();
    tickedAt.current = previous;
    const timer = setInterval(() => {
      const now = performance.now();
      if (!document.hidden) {
        clock.current = Math.min(
          demoLength,
          clock.current + Math.min((now - previous) / 1000, 0.3),
        );
        setElapsed(clock.current);
        if (clock.current >= demoLength) setPlaying(false);
      }
      previous = now;
      tickedAt.current = now;
    }, 100);
    return () => clearInterval(timer);
  }, [active, playing, suspended]);
  function play() {
    if (clock.current >= demoLength) {
      clock.current = 0;
      setElapsed(0);
    }
    setPlaying(value => !value);
  }
  function seek(index: number) {
    clock.current = demoChapters[index].at;
    setElapsed(clock.current);
  }
  // The orb follows the film's own voice meter, read between ticks so it stays smooth.
  const level = () =>
    !playing
      ? 0
      : demoLevel(clock.current + Math.min((performance.now() - tickedAt.current) / 1000, 0.1));
  const state: OrbState = demoState(elapsed);
  return { playing, elapsed, state, level, play, seek, pause: () => setPlaying(false) };
}

const time = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
/** While playing, words light up as the film speaks them; paused, the whole page is lit to read. */
function Words({ words, at }: { words: readonly DemoWord[]; at: number }) {
  return (
    <>
      {words.map(([text, start], i) => (
        <span key={i} className={at >= start ? 'is-spoken' : undefined}>
          {text}{' '}
        </span>
      ))}
    </>
  );
}

export function PreviewSequence({
  sequence,
  onInteract,
}: {
  sequence: ReturnType<typeof usePreviewSequence>;
  onInteract: () => void;
}) {
  const at = sequence.playing ? sequence.elapsed : demoLength;
  // Before the first words appear, show the opening line rather than an empty card.
  const moment = demoMoment(Math.max(sequence.elapsed, demoLines[0].pages[0].at))!;
  const current = demoChapter(sequence.elapsed);
  const ended = sequence.elapsed >= demoLength;
  return (
    <div className="preview-sequence">
      <div className="sequence-caption">
        <button
          onClick={() => {
            onInteract();
            sequence.play();
          }}
          aria-label={
            sequence.playing
              ? 'Pause the scripted example'
              : ended
                ? 'Replay the scripted example'
                : 'Play the scripted example'
          }
        >
          <Icon name={sequence.playing ? 'pause' : ended ? 'replay' : 'play'} size={14} />
          {sequence.playing ? 'Pause' : ended ? 'Replay' : 'Play'}
        </button>
      </div>
      <div className="sequence-words" key={moment.index}>
        <span className={`eyebrow who-${moment.line.who}`}>
          {moment.line.who === 'tsuko' ? 'Tsuko' : 'Founder'}
        </span>
        {moment.page.rows ? (
          <dl className="sequence-brief">
            {moment.page.rows.map(row => (
              <div key={row.label} className={at >= row.at ? 'is-spoken' : undefined}>
                <dt>{row.label}</dt>
                <dd>
                  <Words words={row.words} at={at} />
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p>
            <Words words={moment.page.words} at={at} />
          </p>
        )}
      </div>
      <div className="sequence-chapters" role="group" aria-label="Chapters">
        {demoChapters.map((chapter, index) => {
          const end = index + 1 < demoChapters.length ? demoChapters[index + 1].at : demoLength;
          const progress = Math.max(
            0,
            Math.min(1, (sequence.elapsed - chapter.at) / (end - chapter.at)),
          );
          return (
            <button
              key={chapter.title}
              onClick={() => {
                onInteract();
                sequence.seek(index);
              }}
              aria-label={chapter.title}
              aria-current={current === index ? 'step' : undefined}
            >
              <span style={{ transform: `scaleX(${progress})` }} />
            </button>
          );
        })}
      </div>
      <p className="sequence-stage">
        {demoChapters[current].title}
        <span>
          {time(sequence.elapsed)} / {time(demoLength)}
        </span>
      </p>
    </div>
  );
}
