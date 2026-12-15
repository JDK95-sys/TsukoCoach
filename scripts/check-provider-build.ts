import { checkVoiceConnection } from '../netlify/functions/_shared/voice-check.ts';

// Runs only in Netlify's own build environment. Existing server secrets stay in
// that environment and go solely to the fixed ElevenLabs endpoint. This does
// not write the result into dist, start voice, or fail a recovery deployment.
if (
  process.env.NETLIFY === 'true' &&
  process.env.ELEVENLABS_API_KEY &&
  process.env.ELEVENLABS_AGENT_ID
) {
  const result = await checkVoiceConnection({
    apiKey: process.env.ELEVENLABS_API_KEY,
    agentId: process.env.ELEVENLABS_AGENT_ID,
    branchId: process.env.ELEVENLABS_BRANCH_ID,
    versionId: process.env.ELEVENLABS_VERSION_ID,
  });
  console.log('TSUKO_CONNECTION_CHECK', JSON.stringify(result));
} else {
  console.log(
    'TSUKO_CONNECTION_CHECK',
    JSON.stringify({
      skipped: true,
      reason: 'provider_credentials_not_available_in_netlify_build',
    }),
  );
}
