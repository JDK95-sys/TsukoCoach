import type { Config, Context } from '@netlify/functions';
import { credentials, withAppCors } from './_shared/app-origin.ts';
import {
  assertAccount,
  assertSameOrigin,
  RequestError,
  readBody,
  SESSION_ID,
} from './_shared/pilot.ts';
import {
  createIdea,
  deleteIdea,
  parseIdeaUpdate,
  parseNewIdea,
  readIdeas,
  updateIdea,
} from './_shared/ideas.ts';
import { errorResponse, ideaStore, json } from './_shared/platform.ts';
import { verifiedUser } from './_shared/identity.ts';

// The idea tracker: every confirmed account can keep its AI ideas and what it settled at each of the
// four marks. Each account only ever reaches its own ideas: the key is its verified hashed ID.
export default withAppCors(async (request: Request, context: Context) => {
  try {
    if (!['GET', 'POST', 'PATCH', 'DELETE'].includes(request.method))
      throw new RequestError(405, 'method_not_allowed');
    if (new URL(request.url).search) throw new RequestError(400, 'invalid_idea');
    if (request.method !== 'GET') assertSameOrigin(request);
    const member = assertAccount(await verifiedUser(credentials(request, context)));
    const store = ideaStore(context);
    if (request.method === 'GET') return json({ ideas: await readIdeas(store, member) });
    const body = await readBody(request, request.method === 'PATCH' ? 8_000 : 1024);
    if (request.method === 'POST')
      return json(await createIdea(store, member, parseNewIdea(body), Date.now()));
    if (request.method === 'PATCH')
      return json(await updateIdea(store, member, parseIdeaUpdate(body), Date.now()));
    if (
      Object.keys(body).join(',') !== 'id' ||
      typeof body.id !== 'string' ||
      !SESSION_ID.test(body.id)
    )
      throw new RequestError(400, 'invalid_idea');
    return json(await deleteIdea(store, member, body.id));
  } catch (error) {
    return errorResponse(error);
  }
});
export const config: Config = { path: '/api/ideas' };
