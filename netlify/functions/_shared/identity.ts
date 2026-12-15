import { getIdentityConfig, type User } from '@netlify/identity';
import type { Context } from '@netlify/functions';
import { RequestError } from './pilot.ts';

type IdentityState =
  'signed_out' | 'verified' | 'unconfirmed' | 'invalid_session' | 'identity_unavailable';
type IdentityResult = { user: User | null; state: IdentityState };

export async function readIdentity(
  context: Pick<Context, 'cookies'>,
  fetcher: typeof fetch = fetch,
): Promise<IdentityResult> {
  // In @netlify/identity 2.0.0, getUser() prefers the platform operator token
  // over nf_jwt. That token is for admin operations, not the signed-in user.
  // Verify the request's own cookie with Identity; never trust decoded claims.
  const token = context.cookies.get('nf_jwt');
  if (!token) return { user: null, state: 'signed_out' };
  if (token.length > 16_384 || /[\s\r\n]/.test(token))
    return { user: null, state: 'invalid_session' };
  try {
    const config = getIdentityConfig();
    if (!config?.url) return { user: null, state: 'identity_unavailable' };
    // The endpoint comes from the platform SDK, never the request or user input.
    const url = new URL(`${config.url.replace(/\/$/, '')}/user`);
    if (url.protocol !== 'https:') return { user: null, state: 'identity_unavailable' };
    const result = await fetcher(url, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    if (result.status === 401 || result.status === 403)
      return { user: null, state: 'invalid_session' };
    if (!result.ok) return { user: null, state: 'identity_unavailable' };
    const data: unknown = await result.json();
    if (
      !data ||
      typeof data !== 'object' ||
      !('id' in data) ||
      typeof data.id !== 'string' ||
      !data.id ||
      data.id.length > 200
    ) {
      return { user: null, state: 'identity_unavailable' };
    }
    const raw = data as { id: string; confirmed_at?: unknown; app_metadata?: { roles?: unknown } };
    const confirmedAt =
      typeof raw.confirmed_at === 'string' && Number.isFinite(Date.parse(raw.confirmed_at))
        ? raw.confirmed_at
        : undefined;
    const roles =
      Array.isArray(raw.app_metadata?.roles) &&
      raw.app_metadata.roles.every(role => typeof role === 'string')
        ? (raw.app_metadata.roles as string[])
        : [];
    const user: User = { id: raw.id, confirmedAt, roles };
    return { user, state: confirmedAt ? 'verified' : 'unconfirmed' };
  } catch {
    return { user: null, state: 'identity_unavailable' };
  }
}

export async function verifiedUser(context: Pick<Context, 'cookies'>): Promise<User | null> {
  const result = await readIdentity(context);
  if (result.state === 'identity_unavailable') throw new RequestError(503, 'identity_unavailable');
  return result.user;
}
