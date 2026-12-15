import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { api, ApiError } from './api';
import { anySignal } from './signals';
import { HISTORY_DAYS, type SavedConversation } from './history-types';
import { DecisionNote, noteText } from './DecisionNote';
import { Confirm } from './Modal';
import { downloadText } from './native';
import { brusselsTime as date } from './time';
import { TranscriptLine } from './TranscriptLine';

const title = (conversation: SavedConversation) =>
  conversation.note?.title ||
  conversation.lines.find(line => line.role === 'user')?.message.slice(0, 100) ||
  'A conversation with Tsuko';
function download(conversations: SavedConversation[]) {
  const text = conversations
    .map(
      c =>
        `${title(c)}\n${date(c.createdAt)} (Brussels time)\n${c.complete ? 'Session ended normally' : 'Partial transcript'}\nSpeech recognition can make mistakes.\n\n` +
        (c.note ? `${noteText(c.note)}\n\nTRANSCRIPT\n\n` : '') +
        c.lines
          .map(line => `${line.role === 'user' ? 'You' : 'Tsuko'}\n${line.message}`)
          .join('\n\n'),
    )
    .join('\n\n────────────\n\n');
  downloadText(text, 'Tsuko-Conversations.txt');
}
export function History({
  initialSessionId,
  onDirtyChange,
}: {
  initialSessionId?: string;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const [conversations, setConversations] = useState<SavedConversation[]>([]);
  const [selected, setSelected] = useState<string | null>(initialSessionId ?? null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [leave, setLeave] = useState(false);
  const setDirtyState = useCallback(
    (value: boolean) => {
      setDirty(value);
      onDirtyChange?.(value);
    },
    [onDirtyChange],
  );
  const current = conversations.find(c => c.sessionId === selected);
  useEffect(() => {
    const abort = new AbortController();
    setLoading(true);
    setError('');
    void api<{ conversations: SavedConversation[] }>(
      'history',
      undefined,
      anySignal([abort.signal, AbortSignal.timeout(15_000)]),
    )
      .then(result => {
        if (!abort.signal.aborted) setConversations(result.conversations);
      })
      .catch(error => {
        if (!abort.signal.aborted)
          setError(
            error instanceof ApiError && error.code === 'sign_in_required'
              ? 'Your session has expired. Close this window and sign in again to view your saved conversations.'
              : 'Your conversations couldn’t be loaded. Please try again.',
          );
      })
      .finally(() => {
        if (!abort.signal.aborted) setLoading(false);
      });
    return () => abort.abort();
  }, [reload]);
  async function remove() {
    if (!deleting) return;
    setBusy(true);
    setError('');
    try {
      await api('history', { sessionId: deleting }, AbortSignal.timeout(8000), 'DELETE');
      setConversations(items =>
        deleting === 'all' ? [] : items.filter(item => item.sessionId !== deleting),
      );
      setSelected(null);
      setDeleting(null);
    } catch {
      setError(
        'Deletion couldn’t be confirmed. Your saved conversation is still shown. Please try again.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="history-view">
      {(loading || conversations.length > 0) && (
        <p className="small">
          Keep the thought worth returning to. Saved conversations and notes stay available for{' '}
          {HISTORY_DAYS}&nbsp;days.
        </p>
      )}
      {error && (
        <p className="form-notice" role="alert">
          {error}
        </p>
      )}
      {error && !loading && !conversations.length && (
        <button className="secondary-button" onClick={() => setReload(value => value + 1)}>
          Try loading again
        </button>
      )}
      {loading ? (
        <p role="status">Opening your conversations…</p>
      ) : current ? (
        <>
          <button
            className="text-button back-link"
            onClick={() => {
              if (dirty) setLeave(true);
              else {
                setSelected(null);
                setDeleting(null);
              }
            }}
          >
            <span aria-hidden="true">←</span> All conversations
          </button>
          {leave && (
            <Confirm label="Unsaved note">
              <p>Your note has unsaved changes.</p>
              <div className="history-actions">
                <button
                  className="secondary-button"
                  onClick={() => {
                    setLeave(false);
                    setSelected(null);
                    setDirtyState(false);
                  }}
                >
                  Discard draft
                </button>
                <button className="text-button" onClick={() => setLeave(false)}>
                  Keep editing
                </button>
              </div>
            </Confirm>
          )}
          <h3 className="history-title">{title(current)}</h3>
          <p className="small">
            {date(current.createdAt)} · {current.language === 'nl' ? 'Dutch' : 'English'},{' '}
            {current.complete ? 'session ended' : 'partial transcript'}
          </p>
          <p className="small">Available until {date(current.expiresAt)} (Brussels time).</p>
          <DecisionNote
            key={current.sessionId}
            conversation={current}
            onDirtyChange={setDirtyState}
            onSave={note =>
              setConversations(items =>
                items.map(item =>
                  item.sessionId === current.sessionId ? { ...item, note } : item,
                ),
              )
            }
          />
          <div className="history-actions">
            <button className="secondary-button" onClick={() => download([current])}>
              Download text
            </button>
            <button className="text-button" onClick={() => setDeleting(current.sessionId)}>
              Delete conversation
            </button>
          </div>
          <details className="history-data">
            <summary>About your saved text</summary>
            <p className="small">
              Speech recognition can make mistakes. This is the text received by your browser, not a
              verified recording. No audio playback is stored in this app. Text and notes become
              unavailable after {HISTORY_DAYS}&nbsp;days and are removed at the next daily cleanup.
              Times are shown for Brussels.
            </p>
          </details>
          <h3 className="transcript-heading">
            The conversation <span>{current.lines.length} messages</span>
          </h3>
          {current.lines.map((line, index) => (
            <TranscriptLine
              line={line}
              key={line.id}
              style={{ '--i': Math.min(index, 12) } as CSSProperties}
            />
          ))}
        </>
      ) : conversations.length ? (
        <>
          <div className="history-actions">
            <button className="secondary-button" onClick={() => download(conversations)}>
              Download all
            </button>
            <button className="text-button" onClick={() => setDeleting('all')}>
              Delete all conversations
            </button>
          </div>
          {conversations.map((c, index) => (
            <button
              className="history-item"
              key={c.sessionId}
              style={{ '--i': Math.min(index, 10) } as CSSProperties}
              onClick={() => {
                setSelected(c.sessionId);
                setDeleting(null);
              }}
            >
              <span className="small">
                {date(c.createdAt)} · {c.complete ? 'Session ended' : 'Partial transcript'}
              </span>
              <strong>{title(c)}</strong>
              {c.note?.nextStep && (
                <span className="history-next-step">Next move · {c.note.nextStep}</span>
              )}
              <span className="small">
                {c.language === 'nl' ? 'Dutch' : 'English'} · {c.lines.length} messages
              </span>
            </button>
          ))}
        </>
      ) : (
        !error && (
          <div className="history-empty">
            <p className="modal-display">
              A place for
              <br />
              your perspective.
            </p>
            <p>
              No saved conversations yet. Choose “Save my text transcript” before your next voice
              session to find it here afterwards.
            </p>
            <p className="small">
              Saved conversations and notes stay available for {HISTORY_DAYS}&nbsp;days.
            </p>
          </div>
        )
      )}
      {deleting && (
        <Confirm label="Confirm deletion">
          <h3>
            {deleting === 'all' ? 'Delete all saved conversations?' : 'Delete this conversation?'}
          </h3>
          <p>
            This removes the saved text and decision notes from your account. You cannot undo it.
            Downloads you already made and provider records are separate.
          </p>
          <div className="history-actions">
            <button className="secondary-button" onClick={() => void remove()} disabled={busy}>
              {busy ? 'Deleting…' : deleting === 'all' ? 'Yes, delete all' : 'Yes, delete'}
            </button>
            <button className="text-button" onClick={() => setDeleting(null)} disabled={busy}>
              {deleting === 'all' ? 'Keep them' : 'Keep it'}
            </button>
          </div>
        </Confirm>
      )}
    </div>
  );
}
