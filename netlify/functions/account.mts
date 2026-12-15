import { admin } from '@netlify/identity';
import type { Config, Context } from '@netlify/functions';
import { credentials, withAppCors } from './_shared/app-origin.ts';
import { assertSameOrigin, memberKey, RequestError, readBody } from './_shared/pilot.ts';
import { deleteAccountData } from './_shared/history.ts';
import { deleteAllIdeas } from './_shared/ideas.ts';
import { deleteBilling } from './_shared/billing.ts';
import { billingStore, errorResponse, ideaStore, json, sessionStore } from './_shared/platform.ts';
import { readIdentity } from './_shared/identity.ts';

// Deletes the signed-in person's account from inside the app, as the App Store
// requires: everything personal on their sessions and their idea tracker first, then the Identity
// account. The day's call counts carry no one's ID and stay, so deleting an
// account never gives calls back.
export default withAppCors(async (request: Request, context: Context) => {
  try {
    if (request.method !== 'DELETE') throw new RequestError(405, 'method_not_allowed');
    assertSameOrigin(request);
    const body = await readBody(request, 256);
    if (Object.keys(body).join(',') !== 'confirm' || body.confirm !== 'delete-account')
      throw new RequestError(400, 'invalid_request');
    const identity = await readIdentity(credentials(request, context));
    if (identity.state === 'identity_unavailable')
      throw new RequestError(503, 'identity_unavailable');
    if (!identity.user?.id) throw new RequestError(401, 'sign_in_required');
    await deleteAccountData(sessionStore(context), memberKey(identity.user.id));
    await deleteAllIdeas(ideaStore(context), memberKey(identity.user.id));
    // The billing record goes too. A running subscription is cancelled in Stripe, by the person or the operator.
    await deleteBilling(billingStore(context), memberKey(identity.user.id));
    try {
      await admin.deleteUser(identity.user.id);
    } catch {
      throw new RequestError(503, 'account_delete_failed');
    }
    return json({ deleted: true });
  } catch (error) {
    return errorResponse(error);
  }
});
export const config: Config = { path: '/api/account' };
