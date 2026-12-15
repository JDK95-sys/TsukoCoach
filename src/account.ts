import { useRef, useState, type FormEvent } from 'react';
import { api, failureMessage, type ServiceStatus } from './api';
import { PASSWORD_MIN } from './limits';
import { acceptInvite, login, logout, requestPasswordRecovery, signup, updateUser } from './auth';

/** The account's view of Tsuko from /api/status: signed in, invited, allowance, and whether voice is ready. */
export function useStatus() {
  const [status, setStatus] = useState<ServiceStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const latest = useRef(0);
  // While a sign-in is in flight, answers to earlier requests are dropped: they describe the account before it.
  const signingIn = useRef(false);
  async function refresh() {
    const request = ++latest.current;
    try {
      const next = await api<ServiceStatus>('status');
      if (request !== latest.current || signingIn.current) return;
      setStatus(next);
      setFailed(false);
      return next;
    } catch {
      if (request === latest.current && !signingIn.current) setFailed(true);
    }
  }
  return {
    status,
    setStatus,
    failed,
    refresh,
    signingIn: () => signingIn.current,
    /** Starts a sign-in; false when one is already in flight. */
    hold() {
      if (signingIn.current) return false;
      signingIn.current = true;
      ++latest.current;
      return true;
    },
    release() {
      signingIn.current = false;
    },
  };
}

type AuthCallback = { type: 'invite' | 'recovery'; token?: string };
type AccessOptions = {
  account: ReturnType<typeof useStatus>;
  pilot: boolean;
  /** Shows the access dialog, or closes every dialog. */
  showAccess: () => void;
  closeDialogs: () => void;
  stopCall: () => Promise<void>;
  setError: (message: string) => void;
};

/** Signing in, accepting an invitation, resetting a password, creating an account, signing out and deleting the account. */
export function useAccess({
  account,
  pilot,
  showAccess,
  closeDialogs,
  stopCall,
  setError,
}: AccessOptions) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNoticeText] = useState('');
  // Good news (an email on its way, a finished deletion) shouldn't read as a problem.
  const [noticeIsInfo, setNoticeIsInfo] = useState(false);
  const setNotice = (text: string, info = false) => {
    setNoticeText(text);
    setNoticeIsInfo(info);
  };
  const [callback, setCallback] = useState<AuthCallback | null>(null);
  const [creating, setCreating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  async function authenticate(event: FormEvent) {
    event.preventDefault();
    if (!account.hold()) return;
    setBusy(true);
    setError('');
    setNotice('');
    let passwordWasSet = false;
    try {
      if (callback) {
        const user =
          callback.type === 'invite' && callback.token
            ? await acceptInvite(callback.token, password)
            : await updateUser({ password });
        passwordWasSet = true;
        // @netlify/identity 2.0.0 acceptInvite persists the browser session but
        // omits the server auth cookies. Its public login API writes both.
        // Clear the consumed callback before sign-in so failures never replay it.
        setCallback(null);
        setEmail(user.email ?? '');
        if (!user.email) throw new Error('account_email_unavailable');
        await login(user.email, password);
      } else await login(email.trim(), password);
      setPassword('');
      setCallback(null);
      account.release();
      const next = await account.refresh();
      if (next?.signedIn) closeDialogs();
      else {
        showAccess();
        setNotice(
          next?.authState === 'unconfirmed'
            ? 'Your email address still needs confirmation. Open the confirmation link in your email, then sign in.'
            : next?.authState === 'identity_unavailable' || !next
              ? 'Your password was accepted, but the sign-in service could not be reached to finish verification. Please try again shortly.'
              : next?.authState === 'invalid_session'
                ? 'Your saved session was not accepted. Please sign in again with your existing password.'
                : 'Your browser did not send the sign-in cookie. Open Tsuko directly in Safari with cookies allowed, then sign in.',
        );
      }
    } catch {
      setPassword('');
      setNotice(
        passwordWasSet
          ? 'Your password is set, but sign-in did not finish. Sign in below with the password you just chose.'
          : callback
            ? `That link or password couldn’t be accepted. If you already set a password, choose Sign in instead. Otherwise use at least ${PASSWORD_MIN} characters or ask for a fresh invitation.`
            : 'We couldn’t sign you in. Check your details or use the password reset option.',
      );
    } finally {
      account.release();
      setBusy(false);
    }
  }
  async function createAccount(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setNotice('');
    try {
      await signup(email.trim(), password);
      setCreating(false);
      setNotice(
        'Check your email and open the confirmation link. Then sign in here with your new password.',
        true,
      );
    } catch {
      setNotice(
        'That account couldn’t be created. If you already have one, sign in or reset your password.',
      );
    } finally {
      setPassword('');
      setBusy(false);
    }
  }
  async function recover() {
    if (!email || !email.includes('@')) {
      setNotice('Enter your email address first.');
      return;
    }
    setBusy(true);
    try {
      await requestPasswordRecovery(email);
      setNotice(
        pilot
          ? 'If this email has a pilot account, a reset link is on its way.'
          : 'If this email has an account, a reset link is on its way.',
        true,
      );
    } catch {
      setNotice('The reset request couldn’t be completed. Please try again later.');
    } finally {
      setBusy(false);
    }
  }
  async function signOut() {
    await stopCall();
    try {
      await logout();
      account.setStatus(current =>
        current ? { ...current, signedIn: false, invited: false } : current,
      );
      closeDialogs();
    } catch {
      setError('Sign-out couldn’t be completed. Please try again.');
    }
  }
  async function deleteAccount() {
    setBusy(true);
    setNotice('');
    try {
      await stopCall();
      await api('account', { confirm: 'delete-account' }, AbortSignal.timeout(20_000), 'DELETE');
      // The account is gone, so the provider may refuse the sign-out call; clear this device either way.
      try {
        await logout();
      } catch {
        for (const name of ['nf_jwt', 'nf_refresh'])
          document.cookie = `${name}=; path=/; secure; samesite=lax; expires=Thu, 01 Jan 1970 00:00:00 GMT`;
        try {
          localStorage.removeItem('gotrue.user');
        } catch {
          /* Storage can be unavailable. */
        }
      }
      account.setStatus(current =>
        current ? { ...current, signedIn: false, invited: false, availability: null } : current,
      );
      setConfirmDelete(false);
      setNotice('Your account and saved conversations have been deleted.', true);
    } catch (e) {
      setNotice(failureMessage(e, 'Your account couldn’t be deleted. Please try again.'));
    } finally {
      setBusy(false);
    }
  }
  function refreshAvailability() {
    setBusy(true);
    void account.refresh().finally(() => setBusy(false));
  }

  return {
    email,
    setEmail,
    password,
    setPassword,
    busy,
    notice,
    noticeIsInfo,
    setNotice,
    callback,
    setCallback,
    creating,
    setCreating,
    confirmDelete,
    setConfirmDelete,
    authenticate,
    createAccount,
    recover,
    signOut,
    deleteAccount,
    refreshAvailability,
    /** Leaves an invitation or reset link and offers the ordinary sign-in. */
    ordinarySignIn() {
      setCallback(null);
      setPassword('');
      setNotice('');
    },
    /** Forgets what a closed dialog was showing. */
    reset() {
      setPassword('');
      setNotice('');
      setConfirmDelete(false);
    },
  };
}
