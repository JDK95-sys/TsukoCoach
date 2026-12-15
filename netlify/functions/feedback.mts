import type { Config, Context } from '@netlify/functions';
import { credentials, withAppCors } from './_shared/app-origin.ts';
import {
  assertMember,
  assertSameOrigin,
  RequestError,
  readBody,
  saveFeedback,
} from './_shared/pilot.ts';
import { configuration, errorResponse, json, sessionStore } from './_shared/platform.ts';
import { verifiedUser } from './_shared/identity.ts';

export default withAppCors(async (request: Request, context: Context) => {
  try {
    if (request.method !== 'POST') throw new RequestError(405, 'method_not_allowed');
    assertSameOrigin(request);
    const member = assertMember(
      await verifiedUser(credentials(request, context)),
      configuration().access,
    );
    await saveFeedback(sessionStore(context), member, await readBody(request), Date.now());
    return json({ saved: true });
  } catch (error) {
    return errorResponse(error);
  }
});
export const config: Config = { path: '/api/feedback' };
