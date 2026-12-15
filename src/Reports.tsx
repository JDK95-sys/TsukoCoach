import { useEffect, useState } from 'react';
import { api, failureMessage } from './api';
import { anySignal } from './signals';
import { HISTORY_DAYS } from './history-types';
import { reportOptions, type ReportView } from './report-reasons';
import { brusselsTime } from './time';
import { TranscriptLine } from './TranscriptLine';

const labels = Object.fromEntries(reportOptions);

/** For Tsuko's operators (the "admin" role): every report still kept, newest first. */
export function Reports() {
  const [reports, setReports] = useState<ReportView[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    api<{ reports: ReportView[] }>(
      'reports',
      undefined,
      anySignal([controller.signal, AbortSignal.timeout(15_000)]),
    )
      .then(result => setReports(result.reports))
      .catch(e => {
        if (!controller.signal.aborted) setError(failureMessage(e, 'Reports couldn’t be loaded.'));
      });
    return () => controller.abort();
  }, []);
  if (error)
    return (
      <p className="form-notice" role="alert">
        {error}
      </p>
    );
  if (!reports)
    return (
      <p className="small" role="status">
        Loading reports…
      </p>
    );
  if (!reports.length) return <p>No reports in the last {HISTORY_DAYS}&nbsp;days.</p>;
  return (
    <div className="report-list">
      <p className="small">
        {reports.length} report{reports.length === 1 ? '' : 's'} from the last {HISTORY_DAYS}
        &nbsp;days, newest first, in Brussels time. Each one is deleted with its conversation,{' '}
        {HISTORY_DAYS}&nbsp;days after the call.
      </p>
      {reports.map(report => (
        <article className="report-item" key={report.sessionId}>
          <span className="eyebrow">{labels[report.reason] ?? report.reason}</span>
          {report.detail ? (
            <p className="report-note">“{report.detail}”</p>
          ) : (
            <p className="small">No note.</p>
          )}
          <p className="small">
            Reported {brusselsTime(report.reportedAt)} · conversation started{' '}
            {brusselsTime(report.startedAt)}
          </p>
          {report.conversation ? (
            <details>
              <summary>
                Saved conversation · {report.conversation.length} line
                {report.conversation.length === 1 ? '' : 's'}
              </summary>
              {report.conversation.map((line, index) => (
                <TranscriptLine line={line} person="Person" key={index} />
              ))}
            </details>
          ) : (
            <p className="small">The conversation wasn’t saved, or its owner deleted it.</p>
          )}
          <p className="small report-id">Session {report.sessionId}</p>
        </article>
      ))}
    </div>
  );
}
