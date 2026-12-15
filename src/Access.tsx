import { messages, type ServiceStatus } from './api';
import type { useAccess } from './account';
import { Icon } from './Icon';
import { Confirm } from './Modal';
import { CALL_MINUTES, PASSWORD_MIN, spell } from './limits';
import { sitePage } from './native';

type AccessProps = {
  access: ReturnType<typeof useAccess>;
  status: ServiceStatus | null;
  pilot: boolean;
  perPerson: number | null;
  canSignUp: boolean;
  /** A call is on: account changes wait until it ends. */
  live: boolean;
  checkingConnection: boolean;
  onOpen: (dialog: 'history' | 'reports' | 'pricing') => void;
  onCheckConnection: () => void;
  onWatchExample: () => void;
};

/** The access dialog: the signed-in account with its allowance, or the sign-in, invitation, reset and sign-up form. */
export function Access({
  access,
  status,
  pilot,
  perPerson,
  canSignUp,
  live,
  checkingConnection,
  onOpen,
  onCheckConnection,
  onWatchExample,
}: AccessProps) {
  const { callback, creating, busy, notice } = access;
  const newPassword = Boolean(callback || creating);
  return (
    <>
      <p className="modal-display">
        A small room.
        <br />A considered conversation.
      </p>
      {status && !status.ready && (
        <p className="form-notice is-info" role="status">
          {(status.voiceBlockReason && messages[status.voiceBlockReason]) ??
            messages.pilot_preparing}
        </p>
      )}
      {status?.signedIn && !callback ? (
        <>
          <p>
            {status.invited
              ? pilot
                ? 'You’re signed in to the private pilot.'
                : 'You’re signed in.'
              : 'You’re signed in. Your organiser still needs to activate your pilot place.'}
          </p>
          {status.availability && (
            <div className="access-allowance">
              <span className="eyebrow">{pilot ? 'Your pilot' : 'Today'}</span>
              {status.availability.callsLeft !== null && perPerson !== null && (
                <strong>
                  {status.availability.callsLeft}{' '}
                  <small>{`of ${perPerson} conversation${perPerson === 1 ? '' : 's'} left today`}</small>
                </strong>
              )}
              <p>
                {status.availability.blockedReason
                  ? messages[status.availability.blockedReason]
                  : `Up to ${spell(CALL_MINUTES)} minutes each. A small room for one idea at a time.`}
              </p>
              <button className="text-button" disabled={busy} onClick={access.refreshAvailability}>
                Refresh availability
              </button>
            </div>
          )}
          {status.billing && status.plan && (
            <div className="access-allowance">
              <span className="eyebrow">
                Your plan · {status.plan.plan === 'tsuko' ? 'Tsuko' : 'Free'}
              </span>
              <strong>
                {status.plan.callsLeftThisMonth}{' '}
                <small>{`of ${status.plan.callsPerMonth} conversations left this month`}</small>
              </strong>
              <button className="text-button" onClick={() => onOpen('pricing')}>
                {status.plan.plan === 'tsuko' ? 'Manage your plan' : 'See plans'}
              </button>
            </div>
          )}
          <button className="primary-button" disabled={live} onClick={() => onOpen('history')}>
            Your conversations
          </button>
          <button
            className="secondary-button"
            onClick={() => void access.signOut()}
            disabled={live}
          >
            Sign out
          </button>
          <div className="access-links">
            {status.invited && (
              <button
                className="text-button"
                disabled={live || checkingConnection}
                onClick={onCheckConnection}
              >
                Check voice connection
              </button>
            )}
            {status.admin && (
              <button className="text-button" onClick={() => onOpen('reports')}>
                Reports
              </button>
            )}
            {!access.confirmDelete && (
              <button
                className="text-button"
                disabled={live}
                onClick={() => access.setConfirmDelete(true)}
              >
                Delete account
              </button>
            )}
          </div>
          {access.confirmDelete && (
            <Confirm label="Delete account">
              <p>
                Delete your account and every saved conversation and note? This can’t be undone.
                {pilot && ' Your organiser can invite you again later.'}
              </p>
              {notice && (
                <p className={`form-notice${access.noticeIsInfo ? ' is-info' : ''}`} role="status">
                  {notice}
                </p>
              )}
              <div className="history-actions">
                <button
                  className="secondary-button"
                  disabled={busy || live}
                  onClick={() => void access.deleteAccount()}
                >
                  {busy ? 'Deleting…' : 'Delete my account'}
                </button>
                <button
                  className="text-button"
                  disabled={busy}
                  onClick={() => {
                    access.setConfirmDelete(false);
                    access.setNotice('');
                  }}
                >
                  Keep my account
                </button>
              </div>
            </Confirm>
          )}
        </>
      ) : (
        <form
          onSubmit={event =>
            void (creating ? access.createAccount(event) : access.authenticate(event))
          }
        >
          {!callback && pilot && (
            <p className="access-intro">
              Tsuko is invitation-only for now. Sign in with the email address your invitation went
              to.
            </p>
          )}
          {!callback && (
            <label className="field">
              Email
              <input
                type="email"
                autoComplete="email"
                value={access.email}
                onChange={event => access.setEmail(event.target.value)}
                required
              />
            </label>
          )}
          <label className="field">
            {newPassword ? 'Choose a password' : 'Password'}
            <input
              type="password"
              // Opened from an invitation or reset email, the password is the one thing to do.
              data-autofocus={callback ? '' : undefined}
              autoComplete={newPassword ? 'new-password' : 'current-password'}
              minLength={newPassword ? PASSWORD_MIN : undefined}
              value={access.password}
              onChange={event => access.setPassword(event.target.value)}
              required
            />
          </label>
          {/* Said before the button that creates the account, so it's read before accepting. */}
          {creating && (
            <p className="small">
              You must be 18 or older, and creating an account means you accept the terms.{' '}
              <a href={sitePage('/terms/')} target="_blank" rel="noopener">
                Terms of use <span aria-hidden="true">↗</span>
              </a>{' '}
              ·{' '}
              <a href={sitePage('/privacy/')} target="_blank" rel="noopener">
                Privacy policy <span aria-hidden="true">↗</span>
              </a>
            </p>
          )}
          {notice && (
            <p className={`form-notice${access.noticeIsInfo ? ' is-info' : ''}`} role="status">
              {notice}
            </p>
          )}
          <button
            className="primary-button"
            type="submit"
            disabled={busy}
            aria-busy={busy || undefined}
          >
            {busy
              ? 'One moment…'
              : callback
                ? 'Set password & continue'
                : creating
                  ? 'Create account'
                  : 'Sign in'}
            <Icon name="arrow" />
          </button>
          <div className="access-links">
            {!callback && !creating && (
              <button
                className="text-button"
                type="button"
                onClick={() => void access.recover()}
                disabled={busy}
              >
                Forgot your password?
              </button>
            )}
            {!callback && canSignUp && (
              <button
                className="text-button"
                type="button"
                disabled={busy}
                onClick={() => {
                  access.setCreating(!creating);
                  access.setPassword('');
                  access.setNotice('');
                }}
              >
                {creating ? 'I already have an account' : 'New to Tsuko? Create an account'}
              </button>
            )}
            {callback && (
              <button
                className="text-button"
                type="button"
                onClick={access.ordinarySignIn}
                disabled={busy}
              >
                Sign in instead
              </button>
            )}
          </div>
          {pilot ? (
            !callback && (
              <p className="small">
                No invitation?{' '}
                <button className="inline-link" type="button" onClick={onWatchExample}>
                  Watch an example
                </button>
              </p>
            )
          ) : (
            <p className="small">
              {canSignUp
                ? creating
                  ? `Use at least ${PASSWORD_MIN} characters. We’ll email you a link to confirm your address.`
                  : 'Sign in, or create an account with your email address.'
                : 'Access is by invitation.'}
            </p>
          )}
        </form>
      )}
    </>
  );
}
