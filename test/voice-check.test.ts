import test from 'node:test';
import assert from 'node:assert/strict';
import { checkVoiceConnection } from '../netlify/functions/_shared/voice-check.ts';
import { providerFailureDetails } from '../netlify/functions/_shared/pilot.ts';
import handler from '../netlify/functions/voice-check.mts';
import type { Context } from '@netlify/functions';

const cfg = {
  apiKey: ' fake-secret-key ',
  agentId: 'test-agent',
  branchId: 'test-branch',
  versionId: 'test-version',
};
const signed = () =>
  Response.json({
    signed_url:
      'wss://api.elevenlabs.io/v1/convai/conversation?agent_id=test-agent&conversation_signature=private-signature',
  });

test('connection check uses the fixed provider and app configuration without returning credentials', async () => {
  const calls: URL[] = [];
  const result = await checkVoiceConnection(cfg, async (input, init) => {
    const url = new URL(String(input));
    calls.push(url);
    assert.equal(url.origin, 'https://api.elevenlabs.io');
    assert.equal(new Headers(init?.headers).get('xi-api-key'), 'fake-secret-key');
    assert.equal(init?.redirect, 'error');
    assert.equal(init?.cache, 'no-store');
    assert.ok(init?.signal);
    return url.pathname.includes('/agents/')
      ? Response.json({ privateAgentConfig: 'never-return-this' })
      : signed();
  });
  assert.equal(calls.length, 3);
  assert.equal(calls[1].searchParams.size, 1);
  assert.equal(calls[2].searchParams.get('branch_id'), cfg.branchId);
  assert.equal(calls[2].searchParams.get('version_id'), cfg.versionId);
  assert.equal(calls[2].searchParams.get('include_conversation_id'), 'true');
  assert.equal(result.connectionReady, true);
  assert.equal(result.voiceCallStarted, false);
  assert.doesNotMatch(
    JSON.stringify(result),
    /fake-secret|private-signature|never-return|signed_url"/,
  );
});

test('missing permission is named safely and basic failure stops optional probes', async () => {
  let calls = 0;
  const result = await checkVoiceConnection(cfg, async () => {
    calls++;
    return Response.json(
      {
        detail: {
          status: 'missing_permissions',
          message: 'The key fake-secret-key is missing convai_write permission.',
        },
      },
      { status: 401 },
    );
  });
  assert.equal(calls, 2);
  assert.equal(result.connectionReady, false);
  assert.equal(result.checks[1].requiredPermission, 'convai_write');
  assert.equal(result.checks[1].providerCode, 'missing_permissions');
  assert.doesNotMatch(JSON.stringify(result), /fake-secret-key|message/);
});

test('agent read is diagnosed separately and never becomes an unnecessary connection prerequisite', async () => {
  const result = await checkVoiceConnection(cfg, async url =>
    String(url).includes('/agents/')
      ? Response.json(
          { detail: { status: 'missing_permissions', message: 'Requires convai_read permission' } },
          { status: 401 },
        )
      : signed(),
  );
  assert.equal(result.checks[0].ok, false);
  assert.equal(result.connectionReady, true);
});

test('isolates pinned configuration from single-use option only when the exact app request fails', async () => {
  const urls: URL[] = [];
  const result = await checkVoiceConnection(cfg, async input => {
    const url = new URL(String(input));
    urls.push(url);
    if (url.pathname.includes('/agents/')) return Response.json({});
    return url.searchParams.has('include_conversation_id')
      ? Response.json({}, { status: 422 })
      : signed();
  });
  assert.equal(result.connectionReady, false);
  assert.equal(urls.length, 4);
  assert.equal(result.checks[2].category, 'voice_configuration_rejected');
  assert.equal(result.checks[3].ok, true);
  assert.equal(urls[3].searchParams.has('include_conversation_id'), false);
  assert.equal(urls[3].searchParams.get('version_id'), cfg.versionId);
});

test('unknown upstream errors, ambiguous permission messages and transport details are never echoed', async () => {
  const error = await providerFailureDetails(
    Response.json(
      { detail: { status: 'secret-value', message: 'fake-secret-key convai_write' } },
      { status: 401 },
    ),
  );
  assert.deepEqual(error, {
    category: 'voice_authentication_failed',
    providerCode: 'unknown_provider_error',
  });
  const ambiguous = await providerFailureDetails(
    Response.json(
      {
        detail: {
          status: 'missing_permissions',
          message: 'convai_read convai_write fake-secret-key',
        },
      },
      { status: 401 },
    ),
  );
  assert.equal(ambiguous.requiredPermission, undefined);
  const result = await checkVoiceConnection(cfg, async () => {
    throw new Error('fake-secret-key network details');
  });
  assert.equal(result.checks[1].category, 'provider_request_failed');
  assert.doesNotMatch(JSON.stringify(result), /fake-secret-key|network details/);
});

test('successful HTTP responses with malformed or foreign signed URLs fail the diagnostic', async () => {
  for (const value of ['https://example.com/secret', 'not a URL', null]) {
    const result = await checkVoiceConnection(cfg, async url =>
      String(url).includes('/agents/') ? Response.json({}) : Response.json({ signed_url: value }),
    );
    assert.equal(result.connectionReady, false);
    assert.equal(result.checks[1].category, 'invalid_provider_response');
  }
});

test('diagnostic refuses arbitrary inputs and non-GET requests before authentication or provider calls', async () => {
  const context = {} as Context;
  for (const [request, status] of [
    [new Request('https://tsuko.example/api/voice-check?agent_id=other'), 400],
    [new Request('https://tsuko.example/api/voice-check', { method: 'POST' }), 405],
  ] as const) {
    const response = await handler(request, context);
    assert.equal(response.status, status);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
  }
});
