import { Fragment, type CSSProperties } from 'react';
import { Icon } from './Icon';
import type { OrbState } from './Orb';

// The parts the live call and the sandbox share.

/** The Sharp mode switch. */
export function SharpSwitch({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button
      className={`switch ${on ? 'on' : ''}`}
      role="switch"
      aria-checked={on}
      aria-label="Sharp mode"
      onClick={onToggle}
    >
      <span />
      Sharp
    </button>
  );
}

/** What Tsuko is doing, under the orb. */
export function Presence({ state, label }: { state: OrbState; label: string }) {
  return (
    <div className={`presence-label state-${state}`} aria-live="polite">
      <span />
      {label}
    </div>
  );
}

/** Mute and unmute. */
export function MuteButton({ muted, onToggle }: { muted: boolean; onToggle: () => void }) {
  return (
    <button className="secondary-button" onClick={onToggle}>
      <Icon name={muted ? 'mic' : 'muted'} />
      {muted ? 'Unmute' : 'Mute'}
    </button>
  );
}

/** A title that rises word by word from its baseline (motion.css). It still reads as one line. */
export function Words({ text }: { text: string }) {
  return text.split(' ').map((word, i) => (
    <Fragment key={i}>
      {i > 0 && ' '}
      <span className="word" style={{ '--w': i } as CSSProperties}>
        <span>{word}</span>
      </span>
    </Fragment>
  ));
}
