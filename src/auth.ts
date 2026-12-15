// Sign-in for the website and for the bundled iOS app. On the website, @netlify/identity keeps
// the session in cookies on this origin, and the API reads them. The bundled app runs on
// capacitor://localhost, where those cookies never reach the API, so it signs in against the
// site's Identity endpoint with gotrue-js and sends the access token as a bearer header.
// Invitation and password-reset links always open the website, so they stay web-only.
import * as site from '@netlify/identity';
import GoTrue from 'gotrue-js';
import { bundled, siteOrigin } from './native';
import { beforeAbort } from './signals';

let client: GoTrue | null = null;
const app = () =>
  (client ??= new GoTrue({ APIUrl: `${siteOrigin}/.netlify/identity`, setCookie: false }));
const listeners = new Set<(event: string) => void>();
const emit = (event: 'login' | 'logout') => {
  for (const listener of listeners) {
    try {
      listener(event);
    } catch {
      /* One listener's failure stays its own. */
    }
  }
};

// Identity's requests take no signal, so each gets this long before it counts as failed.
const IDENTITY_MS = 20_000;
const identity = <T>(work: Promise<T>) => beforeAbort(work, AbortSignal.timeout(IDENTITY_MS));

export const acceptInvite = (...args: Parameters<typeof site.acceptInvite>) =>
  identity(site.acceptInvite(...args));
export const updateUser = (...args: Parameters<typeof site.updateUser>) =>
  identity(site.updateUser(...args));
export function handleAuthCallback() {
  if (bundled) return Promise.resolve(null);
  // Tsuko has no external sign-in, so a link carrying an access token is someone else's session.
  // Identity would sign this browser in to it, and what it saved there would be theirs to read.
  if (new URLSearchParams(location.hash.slice(1)).has('access_token')) {
    history.replaceState(null, '', location.pathname + location.search);
    return Promise.resolve(null);
  }
  return identity(site.handleAuthCallback());
}
export async function getUser() {
  return bundled ? app().currentUser() : identity(site.getUser());
}
export async function login(email: string, password: string) {
  if (!bundled) return identity(site.login(email, password));
  const user = await identity(app().login(email, password, true));
  emit('login');
  return user;
}
export async function logout() {
  if (!bundled) return identity(site.logout());
  const user = app().currentUser();
  try {
    if (user) await identity(user.logout());
  } finally {
    user?.clearSession();
    emit('logout');
  }
}
/** Creates an account when Identity registration is open. Identity emails a confirmation link,
 *  which opens the website; after confirming there, people sign in (in the app too). */
export async function signup(email: string, password: string) {
  return identity(bundled ? app().signup(email, password) : site.signup(email, password));
}
export function requestPasswordRecovery(email: string) {
  return identity(
    bundled ? app().requestPasswordRecovery(email) : site.requestPasswordRecovery(email),
  );
}
export function onAuthChange(callback: (event: string) => void) {
  if (!bundled) return site.onAuthChange(callback);
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}
/** Renews an expiring web session; the bundled app renews its token when it reads it. */
export async function refreshSession() {
  if (!bundled) await identity(site.refreshSession());
}
/** The bundled app's bearer header, refreshed when close to expiry. The website sends cookies instead. */
export async function authHeaders(): Promise<Record<string, string>> {
  const user = bundled ? app().currentUser() : null;
  if (!user) return {};
  try {
    return { Authorization: `Bearer ${await identity(user.jwt())}` };
  } catch {
    return {};
  }
}
