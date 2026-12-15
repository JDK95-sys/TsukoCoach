import type { Config, Context } from '@netlify/functions';
import { credentials, withAppCors } from './_shared/app-origin.ts';
import { assertAccount, assertSameOrigin, RequestError, readBody } from './_shared/pilot.ts';
import {
  deleteHistory,
  parseHistory,
  parseNote,
  readHistory,
  saveHistory,
  saveNote,
} from './_shared/history.ts';
import { errorResponse, json, sessionStore } from './_shared/platform.ts';
import { verifiedUser } from './_shared/identity.ts';

export default withAppCors(async (request: Request, context: Context) => {
  try {
    if (!['GET', 'POST', 'PATCH', 'DELETE'].includes(request.method))
      throw new RequestError(405, 'method_not_allowed');
    if (new URL(request.url).search) throw new RequestError(400, 'invalid_history');
    if (request.method !== 'GET') assertSameOrigin(request);
    const member = assertAccount(await verifiedUser(credentials(request, context)));
    const store = sessionStore(context);
    // Access and deletion remain available after the pilot ends or a pilot role is removed.
    if (request.method === 'GET')
      return json({ conversations: await readHistory(store, member, Date.now()) });
    const body = await readBody(
      request,
      request.method === 'POST' ? 256_000 : request.method === 'PATCH' ? 12_000 : 2048,
    );
    if (request.method === 'PATCH')
      return json(await saveNote(store, member, parseNote(body), Date.now()));
    if (request.method === 'DELETE') {
      if (Object.keys(body).join(',') !== 'sessionId')
        throw new RequestError(400, 'invalid_history');
      await deleteHistory(store, member, body.sessionId);
      return json({ deleted: true });
    }
    return json(await saveHistory(store, member, parseHistory(body), Date.now()));
  } catch (error) {
    return errorResponse(error);
  }
});
export const config: Config = { path: '/api/history' };
