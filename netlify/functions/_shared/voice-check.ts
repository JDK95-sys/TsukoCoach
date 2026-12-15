import {
  askProvider,
  isConversationUrl,
  providerFailureDetails,
  signedUrlEndpoint,
} from './pilot.ts';

type ConnectionConfig = { apiKey: string; agentId: string; branchId?: string; versionId?: string };
type Check = {
  check: string;
  ok: boolean;
  httpStatus: number | null;
  category?: string;
  providerCode?: string;
  requiredPermission?: 'convai_read' | 'convai_write';
};

export async function checkVoiceConnection(cfg: ConnectionConfig, fetcher: typeof fetch = fetch) {
  const checks: Check[] = [];
  async function probe(check: string, url: URL, signed: boolean) {
    let httpStatus: number | null = null;
    let result: Check;
    try {
      const response = await askProvider(url, cfg.apiKey, 8000, fetcher);
      httpStatus = response.status;
      if (!response.ok)
        result = { check, ok: false, httpStatus, ...(await providerFailureDetails(response)) };
      else if (signed) {
        const body = await response.json();
        const valid = isConversationUrl(body?.signed_url, cfg.agentId);
        result = {
          check,
          ok: valid,
          httpStatus,
          ...(!valid ? { category: 'invalid_provider_response' } : {}),
        };
      } else {
        // Agent contents are irrelevant here. Do not read, save or return them.
        await response.body?.cancel();
        result = { check, ok: true, httpStatus };
      }
    } catch {
      result = {
        check,
        ok: false,
        httpStatus,
        category: httpStatus === null ? 'provider_request_failed' : 'invalid_provider_response',
      };
    }
    checks.push(result);
    return result.ok;
  }
  const agent = new URL(
    `https://api.elevenlabs.io/v1/convai/agents/${encodeURIComponent(cfg.agentId)}`,
  );
  await probe('agent_read', agent, false);
  // A failed agent-read check must not hide a different signed-URL permission.
  if (!(await probe('signed_url_basic', signedUrlEndpoint(cfg.agentId), true)))
    return report(false);
  const exact = signedUrlEndpoint(cfg.agentId, {
    branch_id: cfg.branchId,
    version_id: cfg.versionId,
    include_conversation_id: 'true',
  });
  const ready = await probe('signed_url_app_configuration', exact, true);
  if (!ready && (cfg.branchId || cfg.versionId)) {
    exact.searchParams.delete('include_conversation_id');
    await probe('signed_url_pinned_version', exact, true);
  }
  return report(ready);

  function report(connectionReady: boolean) {
    return {
      diagnosticVersion: '2026-10-12-2',
      connectionReady,
      voiceCallStarted: false,
      checks,
    };
  }
}
