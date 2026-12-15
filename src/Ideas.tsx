import { useCallback, useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import { api, ApiError, failureMessage } from './api';
import { anySignal } from './signals';
import { Confirm } from './Modal';
import { stages, type Stage } from './referee';
import { currentStage, IDEA_LIMITS, MAX_IDEAS, reachedCount, type Idea } from './ideas-types';
import type { Starter } from './starters';

const markLabel: Record<Stage, string> = {
  goal: 'Goal',
  weak_spot: 'Weak spot',
  better_approach: 'Better plan',
  experiment: 'Test',
};
// What each mark asks of the idea, as the field's prompt.
const markAsk: Record<Stage, string> = {
  goal: 'What should this idea change, and for whom?',
  weak_spot: 'What would break it?',
  better_approach: 'What’s the sharper approach?',
  experiment: 'One small step you can measure.',
};
// The orb takes the form of the mark an idea is working toward, as the home page's story does;
// once all four are reached it is whole again. Stills of the live orb's forms (public/media/marks).
const orbArt: Record<Stage | 'whole', string> = {
  goal: '/media/marks/goal-v1.webp',
  weak_spot: '/media/marks/weak-spot-v1.webp',
  better_approach: '/media/marks/better-plan-v1.webp',
  experiment: '/media/marks/test-v1.webp',
  whole: '/media/marks/orb-v1.webp',
};
const stageLine = (idea: Pick<Idea, 'marks'>) => {
  const stage = currentStage(idea);
  return stage ? `Next · ${markLabel[stage]}` : 'All four marks';
};

/** The orb in the form of the idea's stage. A new stage fades the new form in over the old one. */
export function StageOrb({ idea, large = false }: { idea: Pick<Idea, 'marks'>; large?: boolean }) {
  const stage = currentStage(idea) ?? 'whole';
  return (
    <span className={`stage-orb${large ? ' is-large' : ''}`} aria-hidden="true">
      <img key={stage} src={orbArt[stage]} alt="" width={480} height={480} decoding="async" />
    </span>
  );
}

/** Four segments, one per mark: lit once the mark is reached, the next one marked in pink. */
function Progress({ idea }: { idea: Pick<Idea, 'marks'> }) {
  const next = currentStage(idea);
  return (
    <span className="idea-progress" aria-hidden="true">
      {stages.map(stage => (
        <span
          key={stage}
          className={
            idea.marks[stage]?.trim() ? 'is-reached' : stage === next ? 'is-next' : undefined
          }
        />
      ))}
    </span>
  );
}

/** The line someone can take into a call to work on the idea's next mark. */
function starterFor(idea: Idea): Starter {
  const stage = currentStage(idea);
  const ask = stage
    ? {
        goal: 'Help me say what it should change, and for whom.',
        weak_spot: 'Help me find what would break it.',
        better_approach: 'Help me find a sharper approach.',
        experiment: 'Help me design one small test I can measure.',
      }[stage]
    : 'Push back on the whole plan once more.';
  return {
    title: idea.title,
    subtitle: stage ? `From your ideas · ${markLabel[stage]}` : 'From your ideas',
    prompt: `My AI idea: ${idea.title}. ${ask}`,
  };
}

function IdeaEditor({
  idea,
  onSaved,
  onDirtyChange,
}: {
  idea: Idea;
  onSaved: (idea: Idea) => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const [title, setTitle] = useState(idea.title);
  const [marks, setMarks] = useState(idea.marks);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const dirty =
    title.trim() !== idea.title ||
    stages.some(stage => (marks[stage] ?? '').trim() !== (idea.marks[stage] ?? ''));
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);
  // The orb follows what is written, so filling in a mark moves it on before saving.
  const draft = { marks };
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!dirty || !title.trim()) return;
    setBusy(true);
    setError('');
    try {
      const result = await api<{ idea: Idea }>(
        'ideas',
        { id: idea.id, title, marks, expectedRevision: idea.revision },
        AbortSignal.timeout(10_000),
        'PATCH',
      );
      setTitle(result.idea.title);
      setMarks(result.idea.marks);
      setSaved(true);
      onSaved(result.idea);
    } catch (e) {
      setError(failureMessage(e, 'Your idea couldn’t be saved. Please try again.'));
    } finally {
      setBusy(false);
    }
  }
  const stage = currentStage(draft);
  const count = reachedCount(draft);
  return (
    <form className="idea-editor" onSubmit={event => void save(event)}>
      <figure className="idea-stage">
        <StageOrb idea={draft} large />
        <figcaption>
          <span className="eyebrow">{stage ? markLabel[stage] : 'Ready'}</span>
          <span className="idea-stage-line">
            {stage ? markAsk[stage] : 'All four marks. Run the test, then come back.'}
          </span>
        </figcaption>
      </figure>
      <div
        className="idea-meter"
        role="progressbar"
        aria-label="Marks reached"
        aria-valuemin={0}
        aria-valuemax={4}
        aria-valuenow={count}
        aria-valuetext={`${count} of 4 marks`}
      >
        <Progress idea={draft} />
        <span className="small">{count} of 4 marks</span>
      </div>
      <fieldset disabled={busy}>
        <label className="field">
          Idea
          <input
            value={title}
            maxLength={IDEA_LIMITS.title}
            required
            onChange={e => {
              setTitle(e.target.value);
              setSaved(false);
            }}
          />
        </label>
        <ol className="idea-marks">
          {stages.map((stage, index) => {
            const value = marks[stage] ?? '';
            return (
              <li
                key={stage}
                className={
                  value.trim()
                    ? 'is-reached'
                    : stage === currentStage(draft)
                      ? 'is-next'
                      : undefined
                }
                style={{ '--i': index } as CSSProperties}
              >
                <label className="field">
                  <span className="idea-mark-label">
                    <span className="idea-mark-index">0{index + 1}</span> {markLabel[stage]}
                    {!value.trim() && stage === currentStage(draft) && (
                      <span className="idea-next">Next</span>
                    )}
                  </span>
                  <textarea
                    value={value}
                    maxLength={IDEA_LIMITS.mark}
                    rows={2}
                    placeholder={markAsk[stage]}
                    onChange={e => {
                      setMarks(current => ({ ...current, [stage]: e.target.value }));
                      setSaved(false);
                    }}
                  />
                </label>
              </li>
            );
          })}
        </ol>
      </fieldset>
      {error && (
        <p className="form-notice" role="alert">
          {error} Your draft is still here.
        </p>
      )}
      <div className="note-actions">
        <button className="primary-button" type="submit" disabled={busy || !dirty || !title.trim()}>
          {busy ? 'Saving…' : 'Save idea'}
        </button>
      </div>
      <p className="note-save-state small" role="status">
        {busy
          ? 'Saving to your account…'
          : dirty
            ? 'You have unsaved changes.'
            : saved
              ? 'Idea saved.'
              : 'Your words. Tsuko won’t see them unless you say them in a call.'}
      </p>
    </form>
  );
}

/** Your ideas: each AI idea someone is working on, where it stands on the four marks, and its orb. */
export function Ideas({
  onDirtyChange,
  onTalk,
  canTalk,
}: {
  onDirtyChange?: (dirty: boolean) => void;
  onTalk: (starter: Starter) => void;
  canTalk: boolean;
}) {
  const [ideas, setIdeas] = useState<Idea[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState('');
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [leave, setLeave] = useState(false);
  const setDirtyState = useCallback(
    (value: boolean) => {
      setDirty(value);
      onDirtyChange?.(value);
    },
    [onDirtyChange],
  );
  const current = ideas.find(idea => idea.id === selected);
  useEffect(() => {
    const abort = new AbortController();
    setLoading(true);
    setError('');
    void api<{ ideas: Idea[] }>(
      'ideas',
      undefined,
      anySignal([abort.signal, AbortSignal.timeout(15_000)]),
    )
      .then(result => {
        if (!abort.signal.aborted) setIdeas(result.ideas);
      })
      .catch(e => {
        if (!abort.signal.aborted)
          setError(
            e instanceof ApiError && e.code === 'sign_in_required'
              ? 'Your session has expired. Close this window and sign in again to see your ideas.'
              : 'Your ideas couldn’t be loaded. Please try again.',
          );
      })
      .finally(() => {
        if (!abort.signal.aborted) setLoading(false);
      });
    return () => abort.abort();
  }, [reload]);

  async function add(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    setError('');
    try {
      const result = await api<{ idea: Idea }>('ideas', { title }, AbortSignal.timeout(10_000));
      setIdeas(items => [result.idea, ...items]);
      setTitle('');
      setSelected(result.idea.id);
    } catch (e) {
      setError(failureMessage(e, 'Your idea couldn’t be added. Please try again.'));
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!current) return;
    setBusy(true);
    setError('');
    try {
      await api('ideas', { id: current.id }, AbortSignal.timeout(8000), 'DELETE');
      setIdeas(items => items.filter(item => item.id !== current.id));
      setSelected(null);
      setDeleting(false);
      setDirtyState(false);
    } catch {
      setError('Deletion couldn’t be confirmed. Your idea is still here. Please try again.');
    } finally {
      setBusy(false);
    }
  }
  function back() {
    if (dirty) setLeave(true);
    else {
      setSelected(null);
      setDeleting(false);
    }
  }

  return (
    <div className="ideas-view">
      {error && (
        <p className="form-notice" role="alert">
          {error}
        </p>
      )}
      {error && !loading && !ideas.length && (
        <button className="secondary-button" onClick={() => setReload(value => value + 1)}>
          Try loading again
        </button>
      )}
      {loading ? (
        <p role="status">Opening your ideas…</p>
      ) : current ? (
        <>
          <button className="text-button back-link" onClick={back}>
            <span aria-hidden="true">←</span> All ideas
          </button>
          {leave && (
            <Confirm label="Unsaved idea">
              <p>This idea has unsaved changes.</p>
              <div className="history-actions">
                <button
                  className="secondary-button"
                  onClick={() => {
                    setLeave(false);
                    setSelected(null);
                    setDirtyState(false);
                  }}
                >
                  Discard changes
                </button>
                <button className="text-button" onClick={() => setLeave(false)}>
                  Keep editing
                </button>
              </div>
            </Confirm>
          )}
          <IdeaEditor
            key={current.id}
            idea={current}
            onDirtyChange={setDirtyState}
            onSaved={idea =>
              setIdeas(items => items.map(item => (item.id === idea.id ? idea : item)))
            }
          />
          <div className="history-actions">
            {canTalk && (
              <button
                className="secondary-button"
                disabled={dirty}
                onClick={() => onTalk(starterFor(current))}
              >
                Talk it through
              </button>
            )}
            <button className="text-button" onClick={() => setDeleting(true)}>
              Delete idea
            </button>
          </div>
          {deleting && (
            <Confirm label="Confirm deletion">
              <h3>Delete this idea?</h3>
              <p>This removes the idea and what you wrote at its marks. You cannot undo it.</p>
              <div className="history-actions">
                <button className="secondary-button" onClick={() => void remove()} disabled={busy}>
                  {busy ? 'Deleting…' : 'Yes, delete'}
                </button>
                <button className="text-button" onClick={() => setDeleting(false)} disabled={busy}>
                  Keep it
                </button>
              </div>
            </Confirm>
          )}
        </>
      ) : (
        <>
          {ideas.length === 0 && !error && (
            <div className="history-empty">
              <p className="modal-display">
                Every idea
                <br />
                earns its marks.
              </p>
              <p>
                Name an AI idea you’re working on. Take it through Goal, Weak spot, Better plan and
                Test, and the orb shows where it stands.
              </p>
            </div>
          )}
          {ideas.length < MAX_IDEAS ? (
            <form className="idea-new" onSubmit={event => void add(event)}>
              <label className="field">
                New idea
                <input
                  value={title}
                  maxLength={IDEA_LIMITS.title}
                  placeholder="AI drafts our first replies to support emails"
                  onChange={e => setTitle(e.target.value)}
                  disabled={busy}
                />
              </label>
              <button className="primary-button" type="submit" disabled={busy || !title.trim()}>
                {busy ? 'Adding…' : 'Add idea'}
              </button>
            </form>
          ) : (
            <p className="small">
              You’re tracking {MAX_IDEAS} ideas, as many as Tsuko keeps. Delete one to add another.
            </p>
          )}
          {ideas.length > 0 && (
            <ul className="idea-list" aria-label="Your ideas">
              {ideas.map((idea, index) => (
                <li key={idea.id} style={{ '--i': Math.min(index, 10) } as CSSProperties}>
                  <button
                    className="history-item idea-item"
                    onClick={() => {
                      setSelected(idea.id);
                      setDeleting(false);
                    }}
                  >
                    <StageOrb idea={idea} />
                    <span className="idea-item-text">
                      <strong>{idea.title}</strong>
                      <span className="idea-item-meta">
                        <Progress idea={idea} />
                        <span className="small">
                          {reachedCount(idea)} of 4 · {stageLine(idea)}
                        </span>
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="small">
            Use fictional or public details. Your ideas stay until you delete them or your account.
          </p>
        </>
      )}
    </div>
  );
}
