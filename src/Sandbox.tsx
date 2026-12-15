import { useEffect, useState } from 'react';
import type { Mark } from './referee';
import { Icon } from './Icon';
import { MarksTrack } from './Marks';
import { Orb, type OrbState } from './Orb';
import { PreviewSequence, usePreviewSequence } from './PreviewSequence';
import { speechBands, speechLevel } from './speech';
import { MuteButton, Presence, SharpSwitch } from './CallParts';

/** The motion sandbox's state: the scripted example playing, or an orb state picked by hand, and the preview mute. */
export function useSandbox(active: boolean, suspended: boolean) {
  const sequence = usePreviewSequence(active, suspended);
  const [picked, setPicked] = useState<OrbState | null>(null);
  const [muted, setMuted] = useState(false);
  useEffect(() => {
    setPicked(null);
    setMuted(false);
  }, [active]);
  const state: OrbState = muted ? 'muted' : (picked ?? sequence.state);
  // A picked state gets a simulated voice: full speech while speaking, a quieter one while listening.
  const level = () =>
    muted || suspended
      ? 0
      : picked
        ? picked === 'speaking'
          ? speechLevel(performance.now() / 1000)
          : picked === 'listening'
            ? speechLevel(performance.now() / 1000 + 7.3, 0.35)
            : 0
        : sequence.level();
  // The same simulated voice split into its bands; the scripted example has only its level.
  const bands = () =>
    muted || suspended || !picked
      ? undefined
      : picked === 'speaking'
        ? speechBands(performance.now() / 1000)
        : picked === 'listening'
          ? speechBands(performance.now() / 1000 + 7.3, 0.35)
          : undefined;
  return {
    sequence,
    state,
    level,
    bands,
    muted,
    pick(value: OrbState) {
      sequence.pause();
      setPicked(value);
      setMuted(false);
    },
    follow() {
      setPicked(null);
      setMuted(false);
    },
    toggleMute() {
      setMuted(value => !value);
    },
  };
}

type SandboxProps = {
  sandbox: ReturnType<typeof useSandbox>;
  stateLabel: string;
  accent: { count: number; tone: 'sharp' | 'mark' };
  /** The marks the scripted example has reached, when the marks are on. */
  marks: readonly Mark[] | null;
  latestMark: Mark | null;
  onWatchExample: () => void;
  onHome: () => void;
};

/** A silent, scripted replay of an example session that drives the orb, the marks and the controls without a microphone. */
export function Sandbox({
  sandbox,
  stateLabel,
  accent,
  marks,
  latestMark,
  onWatchExample,
  onHome,
}: SandboxProps) {
  const [sharp, setSharp] = useState(false);
  return (
    <section className="session-layout preview-room">
      <div className="session-heading">
        <SharpSwitch on={sharp} onToggle={() => setSharp(!sharp)} />
        <button className="bar-button" onClick={onWatchExample}>
          Watch an example
        </button>
      </div>
      <div className="preview-banner">
        <Icon name="info" size={17} />
        <span>A scripted tour of the interface, with no microphone or live call.</span>
      </div>
      {marks && <MarksTrack marks={marks} latest={latestMark} />}
      <div className="session-center">
        <Orb
          state={sandbox.state}
          level={sandbox.level}
          bands={sandbox.bands}
          accent={accent.count}
          accentTone={accent.tone}
        />
        <Presence state={sandbox.state} label={stateLabel} />
        <h1 className="session-title">Meet your sparring partner.</h1>
        <p>A little friction can change the way you think.</p>
        <div className="orb-state-picker" role="group" aria-label="Orb states">
          {(['idle', 'listening', 'thinking', 'speaking'] as const).map(value => (
            <button
              key={value}
              aria-pressed={sandbox.state === value}
              onClick={() => sandbox.pick(value)}
            >
              {value[0].toUpperCase() + value.slice(1)}
            </button>
          ))}
        </div>
        <PreviewSequence sequence={sandbox.sequence} onInteract={sandbox.follow} />
        {sharp && (
          <div className="sharp-example" role="status">
            <span className="eyebrow">Sharp mode · scripted example</span>
            <p>
              You’ve promoted a chatbot to head of customer service before giving it a first-day
              checklist.
            </p>
            <p className="small">
              Let’s pick one low-risk conversation and define when a human takes over.
            </p>
          </div>
        )}
      </div>
      <div className="session-bottom">
        <div className="session-controls">
          <MuteButton muted={sandbox.muted} onToggle={sandbox.toggleMute} />
          <button className="primary-button" onClick={onHome}>
            Back to the studio
          </button>
        </div>
      </div>
    </section>
  );
}
