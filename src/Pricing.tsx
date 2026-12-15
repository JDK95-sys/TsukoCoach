import { useState } from 'react';
import { api, failureMessage, type ServiceStatus } from './api';
import { native, sitePage } from './native';
import { PLANS, type Interval } from './plans';
import { brusselsTime } from './time';

const euro = (n: number) => `€${n}`;

/** Opens Stripe Checkout or Stripe's subscription page; both leave the app and come back to it. */
async function go(path: 'checkout' | 'billing-portal', body: object) {
  const { url } = await api<{ url: string }>(path, body, AbortSignal.timeout(15_000));
  window.location.assign(url);
}

/** The two plans, with a monthly/yearly switch and the way to upgrade or manage a subscription. */
export function Pricing({
  status,
  onSignIn,
  initialInterval = 'month',
}: {
  status: ServiceStatus | null;
  onSignIn: () => void;
  initialInterval?: Interval;
}) {
  const [interval, setInterval] = useState<Interval>(initialInterval);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const plan = status?.plan ?? null;
  const paid = plan?.plan === 'tsuko';
  async function act(path: 'checkout' | 'billing-portal') {
    setBusy(true);
    setError('');
    try {
      await go(path, path === 'checkout' ? { interval } : {});
    } catch (e) {
      setError(failureMessage(e, 'Payments couldn’t be opened. Please try again.'));
      setBusy(false);
    }
  }
  const price = interval === 'month' ? PLANS.tsuko.monthly : PLANS.tsuko.yearly;
  return (
    <div className="pricing-view">
      <p className="modal-display">
        A little friction,
        <br />
        every week.
      </p>
      <div className="pricing-switch" role="group" aria-label="Billing period">
        {(['month', 'year'] as const).map(value => (
          <button key={value} aria-pressed={interval === value} onClick={() => setInterval(value)}>
            {value === 'month' ? 'Monthly' : 'Yearly · 2 months free'}
          </button>
        ))}
      </div>
      <ul className="pricing-plans">
        <li className="glass pricing-plan">
          <span className="eyebrow">{PLANS.free.name}</span>
          <strong className="pricing-price">€0</strong>
          <p>{PLANS.free.callsPerMonth} conversations a month. Every feature included.</p>
          {plan?.plan === 'free' && <span className="pricing-current">Your plan</span>}
        </li>
        <li className="glass pricing-plan is-featured">
          <span className="eyebrow">{PLANS.tsuko.name}</span>
          <strong className="pricing-price">
            {euro(price)}
            <small>/{interval === 'month' ? 'month' : 'year'}</small>
          </strong>
          <p>{PLANS.tsuko.callsPerMonth} conversations a month. Every feature included.</p>
          {paid && <span className="pricing-current">Your plan</span>}
        </li>
      </ul>
      <p className="small">
        Both plans include the four marks, Sharp mode, Your ideas and saved conversations. Prices
        include VAT. Cancel any time; your plan runs to the end of its period.{' '}
        <a href={sitePage('/pricing/')} {...(native ? { target: '_blank', rel: 'noopener' } : {})}>
          Full pricing and questions
        </a>
      </p>
      {error && (
        <p className="form-notice" role="alert">
          {error}
        </p>
      )}
      {plan?.paymentProblem && (
        <p className="form-notice" role="alert">
          Your last payment didn’t go through, so you’re on the free plan for now. Update your card
          to get your plan back.
        </p>
      )}
      {status && !status.billing ? (
        <p className="form-notice is-info" role="status">
          Paid plans open soon. Everyone can use Tsuko as it is today.
        </p>
      ) : native ? (
        <p className="small">
          Plans are managed on tsuko.io. Your plan works here once it’s active.
        </p>
      ) : !status?.signedIn ? (
        <button className="primary-button" onClick={onSignIn}>
          Sign in to choose a plan
        </button>
      ) : paid || plan?.paymentProblem ? (
        <>
          {paid && plan?.renewsAt && (
            <p className="small">
              {plan.cancelAtPeriodEnd ? 'Ends' : 'Renews'} {brusselsTime(plan.renewsAt)}.{' '}
              {plan.callsLeftThisMonth} of {plan.callsPerMonth} conversations left this month.
            </p>
          )}
          <button
            className="primary-button"
            disabled={busy}
            onClick={() => void act('billing-portal')}
          >
            {busy ? 'Opening…' : 'Manage your plan'}
          </button>
        </>
      ) : (
        <button className="primary-button" disabled={busy} onClick={() => void act('checkout')}>
          {busy ? 'Opening checkout…' : `Upgrade to Tsuko · ${euro(price)}`}
        </button>
      )}
    </div>
  );
}
