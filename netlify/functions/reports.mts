import type { Config, Context } from '@netlify/functions';
import { credentials, withAppCors } from './_shared/app-origin.ts';
import { assertAccount, isAdmin, listReports, RequestError } from './_shared/pilot.ts';
import { errorResponse, json, sessionStore } from './_shared/platform.ts';
import { verifiedUser } from './_shared/identity.ts';

// Reports for Tsuko's operators: accounts with the "admin" Identity role. Read-only.
export default withAppCors(async (request: Request, context: Context) => {
  try {
    if (request.method !== 'GET') throw new RequestError(405, 'method_not_allowed');
    if (new URL(request.url).search) throw new RequestError(400, 'invalid_query');
    const user = await verifiedUser(credentials(request, context));
    assertAccount(user);
    if (!isAdmin(user)) throw new RequestError(403, 'admin_required');
    const state = await sessionStore(context).getWithMetadata('pilot-v1', { type: 'json' });
    return json({ reports: listReports(state?.data ?? null, Date.now()) });
  } catch (error) {
    return errorResponse(error);
  }
});
export const config: Config = { path: '/api/reports' };
