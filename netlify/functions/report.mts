import type { Config, Context } from '@netlify/functions';
import { credentials, withAppCors } from './_shared/app-origin.ts';
import {
  assertMember,
  assertSameOrigin,
  RequestError,
  readBody,
  saveReport,
} from './_shared/pilot.ts';
import { configuration, errorResponse, json, sessionStore } from './_shared/platform.ts';
import { verifiedUser } from './_shared/identity.ts';

// "Report a problem" after a conversation. The report is kept on the session record for the
// operators, and a log line (reason and random session ID only, never the note) flags it.
export default withAppCors(async (request: Request, context: Context) => {
  try {
    if (request.method !== 'POST') throw new RequestError(405, 'method_not_allowed');
    assertSameOrigin(request);
    const member = assertMember(
      await verifiedUser(credentials(request, context)),
      configuration().access,
    );
    const report = await saveReport(
      sessionStore(context),
      member,
      await readBody(request, 4096),
      Date.now(),
    );
    console.warn(`tsuko report: ${report.reason} on session ${report.sessionId}`);
    return json({ saved: true });
  } catch (error) {
    return errorResponse(error);
  }
});
export const config: Config = { path: '/api/report' };
