import { downloadText } from './native';

export type ConnectionReport = {
  connectionReady: boolean;
  voiceCallStarted: boolean;
  checks: {
    check: string;
    ok: boolean;
    httpStatus: number | null;
    category?: string;
    requiredPermission?: string;
  }[];
};
const labels: Record<string, string> = {
  agent_read: 'Agent access',
  signed_url_basic: 'Voice authorisation',
  signed_url_app_configuration: 'Tsuko’s configured version',
  signed_url_pinned_version: 'Version access',
};
export function ConnectionStatus({
  report,
  error,
  checking,
  retry,
}: {
  report: ConnectionReport | null;
  error: string;
  checking: boolean;
  retry: () => void;
}) {
  const needsWrite = report?.checks.some(
    check => !check.ok && check.requiredPermission === 'convai_write',
  );
  return (
    <>
      <p>This checks your connection without starting a call or using one of your conversations.</p>
      {checking ? (
        <div className="connection-progress" role="status">
          Checking access to Tsuko’s voice…
        </div>
      ) : (
        <>
          {report && (
            <>
              <div className={`connection-summary ${report.connectionReady ? 'is-ready' : ''}`}>
                <span aria-hidden="true">{report.connectionReady ? '✓' : '!'}</span>
                <div>
                  <h3>
                    {report.connectionReady
                      ? 'Voice authorisation is ready.'
                      : 'Voice needs an organiser check.'}
                  </h3>
                  <p>
                    {report.connectionReady
                      ? 'The service can issue a private connection. A real microphone conversation still needs to be tested.'
                      : needsWrite
                        ? 'The server’s ElevenLabs key is missing one permission. Your organiser can add it with the steps below.'
                        : 'The voice provider did not approve every step. Repeatedly starting a call won’t resolve this.'}
                  </p>
                </div>
              </div>
              {needsWrite && (
                <div className="connection-fix">
                  <h3>For the organiser</h3>
                  <ol>
                    <li>In ElevenLabs, open the existing API key used by this Netlify project.</li>
                    <li>
                      Under <strong>ElevenAgents</strong>, select <strong>Write</strong> and save
                      the key’s settings.
                    </li>
                    <li>
                      Return here and select <strong>Check again</strong>.
                    </li>
                  </ol>
                  <p>
                    ElevenLabs reports that the key is missing convai_write: read access alone can’t
                    authorise a voice session. You can edit the key’s permissions without replacing
                    its value in Netlify. Don’t share the key in a message or screenshot.
                  </p>
                </div>
              )}
              <ul className="connection-checks">
                {report.checks.map(check => (
                  <li key={check.check}>
                    <span>{labels[check.check] ?? 'Connection check'}</span>
                    <strong className={check.ok ? 'check-pass' : 'check-fail'}>
                      {check.ok ? 'Passed' : 'Needs attention'}
                    </strong>
                  </li>
                ))}
              </ul>
              <details className="diagnostic-details">
                <summary>Technical details for your organiser</summary>
                <pre className="connection-result">{JSON.stringify(report, null, 2)}</pre>
                <p className="small">This result contains no API key or conversation content.</p>
              </details>
            </>
          )}
          {error && (
            <p className="form-notice" role="alert">
              {error}
            </p>
          )}
          <div className="history-actions">
            {report && (
              <button
                className="primary-button"
                onClick={() =>
                  downloadText(JSON.stringify(report, null, 2), 'Tsuko-Connection-Check.json')
                }
              >
                Download connection report
              </button>
            )}
            <button className="secondary-button" onClick={retry}>
              Check again
            </button>
          </div>
        </>
      )}
    </>
  );
}
