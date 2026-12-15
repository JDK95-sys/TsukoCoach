import { useLayoutEffect, useRef, useState } from 'react';
import { api, failureMessage } from './api';
import type { SessionState } from './session';
import { Icon } from './Icon';
import { PressureResult } from './Marks';
import { HISTORY_DAYS } from './history-types';
import { REPORT_DETAIL_LIMIT, reportOptions, type ReportReason } from './report-reasons';

/** Where the call's closing orb drew its line of light, in the viewport: centre and width. */
export type Horizon = { x: number; y: number; width: number };

type ReflectionProps = {
  session: SessionState;
  /** The line the call ended on, which this page takes over; none with reduced motion. */
  line: Horizon | null;
  onOpenHistory: () => void;
  onHome: () => void;
  onError: (message: string) => void;
};

// When the person chose not to save, the outcome card already says so.
const savedNote: Record<Exclude<SessionState['history'], 'off'>, string> = {
  saved: `Your text transcript is saved in Your conversations for ${HISTORY_DAYS}\u00a0days.`,
  error:
    'The final save could not be confirmed or reached a size limit. Earlier autosaves may be available as a partial transcript.',
  saving: 'Saving your text transcript… Keep Tsuko open for a moment.',
  waiting: 'No text transcript was saved.',
};

/** After a call: the score, the way to the saved conversation, and optional feedback or a problem report. */
export function Reflection({ session, line, onOpenHistory, onHome, onError }: ReflectionProps) {
  // The line of light the call closed on travels from where the orb drew it to the top of this
  // page, and the title rises from it.
  const horizon = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = horizon.current;
    if (!element || !line) return;
    const box = element.getBoundingClientRect();
    if (!box.width) return;
    const dx = line.x - (box.left + box.width / 2),
      dy = line.y - (box.top + box.height / 2);
    element.animate(
      [
        {
          transform: `translate(${dx}px, ${dy}px) scaleX(${line.width / box.width})`,
          filter: 'brightness(2.2)',
        },
        { transform: 'none', filter: 'none' },
      ],
      { duration: 900, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', fill: 'backwards' },
    );
    // Only the line this page opened with travels.
  }, []);
  // One request at a time; only the form that sent it says so.
  const [sending, setSending] = useState<'feedback' | 'report' | null>(null);
  const [rating, setRating] = useState<number | null>(null);
  const [reuse, setReuse] = useState<boolean | null>(null);
  const [feedbackSent, setFeedbackSent] = useState(false);
  const [reportReason, setReportReason] = useState<ReportReason | null>(null);
  const [reportDetail, setReportDetail] = useState('');
  const [reportSent, setReportSent] = useState(false);

  async function send(
    form: 'feedback' | 'report',
    body: () => Promise<unknown>,
    done: () => void,
    failure: string,
  ) {
    setSending(form);
    onError('');
    try {
      await body();
      done();
    } catch (e) {
      onError(failureMessage(e, failure));
    } finally {
      setSending(null);
    }
  }
  function sendFeedback() {
    if (rating === null || reuse === null || !session.sessionId) return;
    void send(
      'feedback',
      () => api('feedback', { sessionId: session.sessionId, rating, wouldReuse: reuse }),
      () => setFeedbackSent(true),
      'Feedback couldn’t be sent.',
    );
  }
  function sendReport() {
    if (reportReason === null || !session.sessionId) return;
    const detail = reportDetail.trim();
    void send(
      'report',
      () =>
        api('report', {
          sessionId: session.sessionId,
          reason: reportReason,
          ...(detail ? { detail } : {}),
        }),
      () => setReportSent(true),
      'The report couldn’t be sent.',
    );
  }

  return (
    <section className="reflection">
      <div ref={horizon} className={`horizon${line ? ' is-handed' : ''}`} aria-hidden="true" />
      <h1>
        <span className="line">
          <span>Keep the useful part.</span>
        </span>{' '}
        <span className="line">
          <span>
            <em>Choose your next move.</em>
          </span>
        </span>
      </h1>
      <p className="lead">{session.endMessage}</p>
      {session.marking !== 'off' && session.marking !== 'live' && (
        <PressureResult marks={session.marks} marking={session.marking} />
      )}
      <div className="glass outcome-card">
        <h2>What will you test?</h2>
        <p>
          A stronger question. One assumption to check. A small next step you can actually take.
        </p>
        {session.history !== 'off' ? (
          <button
            className="primary-button"
            disabled={session.history === 'saving' || session.history === 'waiting'}
            onClick={onOpenHistory}
          >
            {session.history === 'saving'
              ? 'Saving your conversation…'
              : 'Open conversation & add a note'}
            <Icon name="arrow" />
          </button>
        ) : (
          <p className="small">
            You chose not to save this conversation. Its transcript has been cleared. Take a moment
            to keep your next step somewhere of your own.
          </p>
        )}
      </div>

      <details className="feedback-section">
        <summary>
          {feedbackSent
            ? 'Thank you. Your feedback is in.'
            : 'Was this useful? Share two quick answers.'}
        </summary>
        <div className="glass feedback-card">
          {feedbackSent ? (
            <>
              <span className="success-mark">
                <Icon name="check" size={26} />
              </span>
              <h2>Your feedback is in.</h2>
              <p>It helps decide what Tsuko should become next.</p>
            </>
          ) : (
            <>
              <h2>How useful was your session?</h2>
              <div className="rating" role="group" aria-label="Session usefulness">
                {[1, 2, 3, 4, 5].map(value => (
                  <button
                    key={value}
                    aria-label={`${value} out of 5`}
                    aria-pressed={rating === value}
                    onClick={() => setRating(value)}
                  >
                    {value}
                  </button>
                ))}
              </div>
              <div className="rating-labels">
                <span>Not useful</span>
                <span>Very useful</span>
              </div>
              <h3>Would you have another conversation?</h3>
              <div className="reuse-options">
                {[true, false].map(value => (
                  <button
                    key={String(value)}
                    aria-pressed={reuse === value}
                    onClick={() => setReuse(value)}
                  >
                    {value ? 'Yes, I would' : 'Not for me'}
                  </button>
                ))}
              </div>
              <p className="small">
                Optional. Two answers and a random session ID; no audio or transcript. Session
                feedback is removed after {HISTORY_DAYS}&nbsp;days, at the next daily cleanup.
              </p>
              <button
                className="primary-button"
                onClick={sendFeedback}
                disabled={sending !== null || rating === null || reuse === null}
                aria-busy={sending === 'feedback' || undefined}
              >
                {sending === 'feedback' ? 'Sending…' : 'Send feedback'}
                <Icon name="arrow" />
              </button>
            </>
          )}
        </div>
      </details>

      <details className="feedback-section">
        <summary>
          {reportSent
            ? 'Thank you. Your report is in.'
            : 'Something wrong? Report a problem with this conversation.'}
        </summary>
        <div className="glass feedback-card">
          {reportSent ? (
            <>
              <span className="success-mark">
                <Icon name="check" size={26} />
              </span>
              <h2>Your report is in.</h2>
              <p>It goes to the people who run Tsuko, with this session’s random ID.</p>
            </>
          ) : (
            <>
              <h2>What went wrong?</h2>
              <div
                className="reuse-options report-reasons"
                role="group"
                aria-label="What went wrong"
              >
                {reportOptions.map(([value, label]) => (
                  <button
                    key={value}
                    aria-pressed={reportReason === value}
                    onClick={() => setReportReason(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <label className="field">
                Tell us more (optional)
                <textarea
                  value={reportDetail}
                  maxLength={REPORT_DETAIL_LIMIT}
                  rows={3}
                  onChange={event => setReportDetail(event.target.value)}
                  placeholder="What did Tsuko say or do?"
                />
              </label>
              <p className="small">
                Leave out personal details. If you saved this conversation, the people reviewing
                your report can read its text until it expires after {HISTORY_DAYS}&nbsp;days.
              </p>
              <button
                className="primary-button"
                onClick={sendReport}
                disabled={sending !== null || reportReason === null}
                aria-busy={sending === 'report' || undefined}
              >
                {sending === 'report' ? 'Sending…' : 'Send report'}
                <Icon name="arrow" />
              </button>
            </>
          )}
        </div>
      </details>

      <button className="text-button back-link" onClick={onHome} disabled={sending !== null}>
        <span aria-hidden="true">←</span> Back to the studio
      </button>
      {session.history !== 'off' && (
        <>
          <p className="small" role="status">
            {savedNote[session.history]}
          </p>
          <button className="text-button" onClick={onOpenHistory}>
            Your conversations
          </button>
        </>
      )}
    </section>
  );
}
