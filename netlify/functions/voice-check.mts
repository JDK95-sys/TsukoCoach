import type { Config, Context } from '@netlify/functions';
import { credentials, withAppCors } from './_shared/app-origin.ts';
import { assertMember, RequestError } from './_shared/pilot.ts';
import { verifiedUser } from './_shared/identity.ts';
import { configuration, errorResponse, json } from './_shared/platform.ts';
import { checkVoiceConnection } from './_shared/voice-check.ts';

export default withAppCors(async (request: Request, context: Context) => {
  try {
    if (request.method !== 'GET') throw new RequestError(405, 'method_not_allowed');
    if (new URL(request.url).search) throw new RequestError(400, 'invalid_query');
    const user = await verifiedUser(credentials(request, context));
    const cfg = configuration();
    assertMember(user, cfg.access);
    const pilot = cfg.access.mode === 'pilot';
    if (!cfg.enabled || !cfg.apiKey || !cfg.agentId || (pilot && !Number.isFinite(cfg.closesAt)))
      throw new RequestError(503, 'pilot_preparing');
    if (Date.now() >= cfg.closesAt)
      throw new RequestError(403, pilot ? 'pilot_closed' : 'service_closed');
    // Fixed provider and server config only. No stored data, quota reservation,
    // WebSocket connection, audio or credentials are returned by this check.
    return json(await checkVoiceConnection(cfg));
  } catch (error) {
    return errorResponse(error);
  }
});
export const config: Config = { path: '/api/voice-check' };
