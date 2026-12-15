import type { Config, Context } from '@netlify/functions';
import { credentials, withAppCors } from './_shared/app-origin.ts';
import {
  assertMember,
  assertSameOrigin,
  claimReferee,
  issueRefereeUrl,
  RequestError,
  readBody,
} from './_shared/pilot.ts';
import { configuration, errorResponse, json, sessionStore } from './_shared/platform.ts';
import { verifiedUser } from './_shared/identity.ts';

/** A signed URL for the text-only referee that lights the four marks, once per live call. The call
 * itself never depends on this: the app asks after the call has started, and any refusal means no marks. */
export default withAppCors(async (request: Request, context: Context) => {
  try {
    if (request.method !== 'POST') throw new RequestError(405, 'method_not_allowed');
    assertSameOrigin(request);
    const body = await readBody(request);
    const cfg = configuration();
    const member = assertMember(await verifiedUser(credentials(request, context)), cfg.access);
    if (!cfg.enabled || !cfg.apiKey || !cfg.refereeAgentId)
      throw new RequestError(404, 'marks_off');
    await claimReferee(sessionStore(context), member, body, Date.now());
    const refereeUrl = await issueRefereeUrl({ apiKey: cfg.apiKey, agentId: cfg.refereeAgentId });
    if (!refereeUrl) throw new RequestError(503, 'marks_unavailable');
    return json({ refereeUrl });
  } catch (error) {
    return errorResponse(error);
  }
});
export const config: Config = { path: '/api/referee' };
