import { useEffect, useState, type CSSProperties } from 'react';
import { stages, type Mark, type Stage } from './referee';

const markLabel: Record<Stage, string> = {
  goal: 'Goal',
  weak_spot: 'Weak spot',
  better_approach: 'Better plan',
  experiment: 'Test',
};
const reachedLabel: Record<Stage, string> = {
  goal: 'Goal set',
  weak_spot: 'Weak spot found',
  better_approach: 'Better plan made',
  experiment: 'Test ready',
};
// What to aim for next, shown under the marks during a call.
const nextHint: Record<Stage, string> = {
  goal: 'Say what the idea should achieve, and for whom.',
  weak_spot: 'Ask Tsuko what would break it.',
  better_approach: 'Ask for a better approach or a sharper prompt.',
  experiment: 'Agree on one small test you can measure.',
};
// After a call that missed a mark, the first one missed says what to try next time.
const advice: Record<Stage, string> = {
  goal: 'The goal never got specific. Next time, start with what should change, and for whom.',
  weak_spot: 'No weak spot yet. Next time, ask Tsuko what would break this idea.',
  better_approach: 'No better plan yet. Next time, ask Tsuko for a sharper approach or prompt.',
  experiment: 'No test yet. Next time, agree on one small step and how you would measure it.',
};
// When the scripted example in the motion sandbox reaches each mark, on the film's timeline.
export const demoMarks: readonly (Mark & { at: number })[] = [
  { stage: 'goal', at: 14.3, summary: 'An honest board update on twelve cancellations' },
  { stage: 'weak_spot', at: 27.0, summary: 'Two interviews can’t explain all twelve departures' },
  {
    stage: 'better_approach',
    at: 60.6,
    summary: 'A prompt with only the known facts that flags unsupported claims',
  },
  {
    stage: 'experiment',
    at: 76.1,
    summary: 'A colleague counts unsupported claims against the usual prompt',
  },
];

function Check() {
  return (
    <svg
      width="10"
      height="10"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 12l4 4L19 6" />
    </svg>
  );
}

/** How long a newly reached mark holds the line under the marks. */
export const MARK_MOMENT_SECONDS = 6;

/** True for a moment after `key` changes, so a newly reached mark gets its moment. */
export function useRecent(key: number | null) {
  const [recent, setRecent] = useState(false);
  useEffect(() => {
    if (key === null) {
      setRecent(false);
      return;
    }
    setRecent(true);
    const timer = setTimeout(() => setRecent(false), MARK_MOMENT_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [key]);
  return recent;
}

/** The four marks during a call or the sandbox, with one line under them: the mark just reached, or what to aim for next. */
export function MarksTrack({
  marks,
  latest,
  paused = false,
}: {
  marks: readonly Mark[];
  latest: Mark | null;
  paused?: boolean;
}) {
  const reached = new Map(marks.map(mark => [mark.stage, mark.summary]));
  const next = stages.find(stage => !reached.has(stage));
  const line = paused
    ? { key: 'paused', tag: 'Paused', text: 'Marks are paused for the rest of this call.' }
    : latest
      ? {
          key: `${latest.stage}:${latest.summary}`,
          tag: reachedLabel[latest.stage],
          text: latest.summary,
        }
      : next
        ? { key: `next:${next}`, tag: 'Next', text: nextHint[next] }
        : { key: 'all', tag: 'All four', text: 'Every mark reached. Wrap up, or keep testing.' };
  return (
    <div className={`marks-track${paused ? ' is-paused' : ''}`}>
      <ol className="marks-row" aria-label={`Pressure test, ${reached.size} of 4 marks reached`}>
        {stages.map(stage => (
          <li
            key={stage}
            className={reached.has(stage) ? 'is-reached' : undefined}
            aria-label={`${markLabel[stage]}: ${reached.get(stage) ?? 'not reached yet'}`}
          >
            <span className="mark-dot" aria-hidden="true">
              <Check />
            </span>
            {markLabel[stage]}
          </li>
        ))}
      </ol>
      <p className="marks-line" aria-hidden="true">
        <span key={line.key}>
          <b>{line.tag}</b> {line.text}
        </span>
      </p>
      {/* Screen readers hear a mark when it's reached, not every change of the line. */}
      <span className="visually-hidden" aria-live="polite">
        {latest
          ? `${markLabel[latest.stage]} reached: ${latest.summary}`
          : paused
            ? 'Marks are paused for the rest of this call.'
            : ''}
      </span>
    </div>
  );
}

function briefText(marks: readonly Mark[]) {
  const reached = new Map(marks.map(mark => [mark.stage, mark.summary]));
  return [
    `Tsuko pressure test: ${reached.size} of 4 marks`,
    ...stages.map(stage => `${markLabel[stage]}: ${reached.get(stage) ?? 'not reached'}`),
  ].join('\n');
}

/** The score after a call: how many marks, what each one was, and what to try next time. */
export function PressureResult({
  marks,
  marking,
}: {
  marks: readonly Mark[];
  marking: 'scoring' | 'done' | 'lost';
}) {
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(null), 2400);
    return () => clearTimeout(timer);
  }, [copied]);
  const reached = new Map(marks.map(mark => [mark.stage, mark.summary]));
  const missing = stages.find(stage => !reached.has(stage));
  // With all four marks there is nothing left to score.
  const scoring = marking === 'scoring' && Boolean(missing);
  const verdict = !missing
    ? 'All four marks. You leave with a goal, its weak spot, a better plan and a test to run.'
    : scoring
      ? 'Scoring the last exchange…'
      : advice[missing];
  async function copy() {
    try {
      await navigator.clipboard.writeText(briefText(marks));
      setCopied('yes');
    } catch {
      setCopied('failed');
    }
  }
  return (
    <section
      className="glass pressure-result"
      aria-labelledby="pressure-title"
      data-complete={!scoring && !missing ? '' : undefined}
      aria-busy={scoring || undefined}
    >
      <div className="pressure-head">
        <h2 className="eyebrow" id="pressure-title">
          Pressure test
        </h2>
        <p className="pressure-score">
          <strong key={reached.size}>{reached.size}</strong>
          <span>of 4 marks</span>
        </p>
      </div>
      <p className="pressure-verdict" aria-live="polite">
        {verdict}
      </p>
      {marking === 'lost' && (
        <p className="small pressure-note">
          Scoring stopped partway through the call, so a mark may be missing.
        </p>
      )}
      <ol className="pressure-rows">
        {stages.map((stage, index) => (
          <li
            key={stage}
            className={reached.has(stage) ? 'is-reached' : undefined}
            style={{ '--i': index } as CSSProperties}
          >
            <span className="mark-dot" aria-hidden="true">
              <Check />
            </span>
            <div>
              <h3>{markLabel[stage]}</h3>
              <p>{reached.get(stage) ?? (scoring ? 'Still scoring' : 'Not reached')}</p>
            </div>
          </li>
        ))}
      </ol>
      <button
        className="secondary-button pressure-copy"
        onClick={() => void copy()}
        disabled={!reached.size}
      >
        {copied === 'yes' ? 'Copied' : copied === 'failed' ? 'Couldn’t copy' : 'Copy as a brief'}
      </button>
    </section>
  );
}
