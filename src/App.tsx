import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
} from 'react';
import { transition, useScrolled, useStage } from './motion';
import { getUser, handleAuthCallback, onAuthChange } from './auth';
import { api, failureMessage } from './api';
import { useAccess, useStatus } from './account';
import { SessionController } from './session';
import { Icon } from './Icon';
import { Confirm, Modal } from './Modal';
import { Home } from './Home';
import { CallRoom } from './CallRoom';
import { Sandbox, useSandbox } from './Sandbox';
import { Reflection, type Horizon } from './Reflection';
import { Access } from './Access';
import { About, Consent, Install, Privacy, SharpConsent, Transcript } from './Dialogs';
import { History } from './History';
import { Ideas } from './Ideas';
import { Pricing } from './Pricing';
import { Reports } from './Reports';
import { FilmPreview } from './FilmPreview';
import { AmbientLight } from './AmbientLight';
import { ConnectionStatus, type ConnectionReport } from './ConnectionStatus';
import { EXHALE_MS, LINE_HALF_WIDTH, type OrbState } from './Orb';
import { keepScreenAwake, native, sitePage, startNative, tap } from './native';
import { demoMarks, MARK_MOMENT_SECONDS, useRecent } from './Marks';
import type { Starter } from './starters';

type Screen = 'home' | 'film' | 'sandbox' | 'call' | 'reflection';
// Deeper screens rank higher: leaving for one moves the page up and away, coming back moves it down.
const depth: Record<Screen, number> = {
  home: 0,
  film: 1,
  sandbox: 2,
  call: 2,
  reflection: 3,
};
// A screen's exit, on the motion grid's beat (motion.css).
const SCREEN_EXIT_MS = 200;
// The closing orb's line of light holds this long before the page after the call takes it over.
const LINE_HOLD_MS = 250;

type Dialog =
  | 'history'
  | 'ideas'
  | 'pricing'
  | 'access'
  | 'privacy'
  | 'install'
  | 'consent'
  | 'sharp'
  | 'transcript'
  | 'about'
  | 'connection'
  | 'reports';

export function App() {
  const controller = useRef(new SessionController()).current;
  const session = useSyncExternalStore(controller.subscribe, controller.snapshot);
  const account = useStatus();
  const { status } = account;
  const [dialog, setDialog] = useState<Dialog | null>(null);
  // A dialog that closes stays mounted, marked as closing, until it has animated out.
  const [closingDialog, setClosingDialog] = useState<Dialog | null>(null);
  const [openedDialog, setOpenedDialog] = useState<Dialog | null>(null);
  if (dialog !== openedDialog) {
    setOpenedDialog(dialog);
    setClosingDialog(dialog ? null : openedDialog);
  }
  const [error, setError] = useState('');
  const [online, setOnline] = useState(navigator.onLine);
  const [language, setLanguage] = useState<'en' | 'nl'>('en');
  const [chosen, setChosen] = useState<Starter | null>(null);
  const [preview, setPreview] = useState(false);
  const [previewTab, setPreviewTab] = useState<'film' | 'interactive'>('film');
  const [connectionCheck, setConnectionCheck] = useState('');
  const [connectionReport, setConnectionReport] = useState<ConnectionReport | null>(null);
  const [checkingConnection, setCheckingConnection] = useState(false);
  const [authEpoch, setAuthEpoch] = useState(0);
  // Each increase lights the orb: the call has just connected. A new call starts again from none
  // while its room renders, so the orb never mounts with an earlier call's ignition.
  const [ignite, setIgnite] = useState(0);
  const [ignitedPhase, setIgnitedPhase] = useState(session.phase);
  if (session.phase !== ignitedPhase) {
    setIgnitedPhase(session.phase);
    if (session.phase === 'connecting') setIgnite(0);
    if (session.phase === 'active') setIgnite(count => count + 1);
  }
  const [exhaled, setExhaled] = useState(false);
  // Where the closing orb's line of light was, so the page after the call can take it over.
  const [line, setLine] = useState<Horizon | null>(null);
  const [historyDirty, setHistoryDirty] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  // The orb's edge flashes when Sharp mode starts and when a mark is reached.
  const [accent, setAccent] = useState<{ count: number; tone: 'sharp' | 'mark' }>({
    count: 0,
    tone: 'sharp',
  });
  const sandbox = useSandbox(preview && previewTab === 'interactive', !!dialog);
  const scrolled = useScrolled();
  const callbackResult = useRef<ReturnType<typeof handleAuthCallback> | null>(null);

  const live = ['connecting', 'active', 'ending'].includes(session.phase);
  const inStudio = live || preview;
  // The pilot's wording and limits, or members mode (any confirmed account, a daily allowance).
  const pilot = status?.access !== 'members';
  const perPerson = status?.callsPerPerson ?? null;
  const canSignUp = !pilot && Boolean(status?.signupOpen);
  const access = useAccess({
    account,
    pilot,
    showAccess: () => setDialog('access'),
    closeDialogs: () => setDialog(null),
    stopCall: () => controller.stop(),
    setError,
  });

  // In the iOS app the screen stays awake for the whole call (locking it would end the call),
  // and connecting and ending are felt as well as seen.
  const wasLive = useRef(false),
    wasActive = useRef(false);
  useEffect(() => {
    const active = session.phase === 'active';
    if (live !== wasLive.current) void keepScreenAwake(live);
    if (active && !wasActive.current) void tap('medium');
    if (!live && wasLive.current) void tap();
    wasLive.current = live;
    wasActive.current = active;
  }, [live, session.phase]);
  useEffect(() => {
    void startNative();
  }, []);

  useEffect(() => {
    if (session.sharp) setAccent(value => ({ count: value.count + 1, tone: 'sharp' }));
  }, [session.sharp]);
  // Each visit to the call screen or the sandbox starts without a leftover flash.
  useEffect(() => {
    if (inStudio) setAccent({ count: 0, tone: 'sharp' });
  }, [inStudio]);
  const latestSeq = session.marks.reduce((top, mark) => Math.max(top, mark.seq), 0);
  const latestMark = session.marks.find(mark => mark.seq === latestSeq) ?? null;
  const markIsNew = useRecent(latestSeq || null);
  useEffect(() => {
    if (latestSeq) setAccent(value => ({ count: value.count + 1, tone: 'mark' }));
  }, [latestSeq]);
  // The sandbox shows the marks at the moments the scripted example reaches them.
  const demoReached =
    preview && status?.marks ? demoMarks.filter(mark => sandbox.sequence.elapsed >= mark.at) : [];
  const demoLatest = demoReached.at(-1);
  useEffect(() => {
    if (demoReached.length && sandbox.sequence.playing)
      setAccent(value => ({ count: value.count + 1, tone: 'mark' }));
  }, [demoReached.length]);

  // A call that connected closes; one that never did (no ignition yet) is simply cancelled.
  const closing = session.phase === 'ended' || (session.phase === 'ending' && ignite > 0);
  const orbState: OrbState = preview
    ? sandbox.state
    : closing
      ? 'idle'
      : session.phase === 'connecting'
        ? 'thinking'
        : session.mode === 'speaking'
          ? 'speaking'
          : session.muted
            ? 'muted'
            : session.mode;
  const stateLabel =
    orbState === 'speaking'
      ? `Tsuko is speaking${!preview && session.muted ? '\u00a0· mic muted' : ''}`
      : orbState === 'thinking'
        ? 'Thinking it through'
        : orbState === 'muted'
          ? 'Microphone muted'
          : orbState === 'idle'
            ? 'A moment of possibility'
            : 'I’m listening';
  const canTalk = Boolean(
    status?.ready && status.signedIn && status.invited && !status.availability?.blockedReason,
  );
  const startDisabled = !online || session.needsReload || (!status && !account.failed);
  const startLabel =
    !status && !account.failed
      ? 'Checking access…'
      : status?.ready
        ? !status.signedIn
          ? 'Sign in to talk'
          : status.invited && !status.availability?.blockedReason
            ? 'Begin a conversation'
            : pilot
              ? 'View pilot access'
              : 'View your access'
        : pilot
          ? 'Check pilot access'
          : 'Check access';
  // A chosen starting line follows the person into the call until they first speak.
  const cue =
    !preview &&
    chosen &&
    (session.phase === 'connecting' || session.phase === 'active') &&
    !session.lines.some(line => line.role === 'user')
      ? chosen.prompt
      : null;
  const displayedError = error || session.error;

  // The call screen stays while the orb exhales into a line of light. Then the page after the call
  // comes in with that line, measured here where the orb drew it: the orb's centre sits 44.2 % down
  // its box and its radius is 30 % of the box (Orb.tsx).
  useEffect(() => {
    if (!closing) {
      setExhaled(false);
      return;
    }
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timer = setTimeout(
      () => {
        const orb = document
          .querySelector('.session-center > .living-orb .orb-surface')
          ?.getBoundingClientRect();
        setLine(
          orb && !reduced
            ? {
                x: orb.left + orb.width / 2,
                y: orb.top + orb.height * 0.442,
                width: orb.width * 0.6 * LINE_HALF_WIDTH,
              }
            : null,
        );
        setExhaled(true);
      },
      reduced ? 0 : EXHALE_MS + LINE_HOLD_MS,
    );
    return () => clearTimeout(timer);
  }, [closing]);
  const screen: Screen =
    session.phase === 'ended'
      ? exhaled
        ? 'reflection'
        : 'call'
      : preview
        ? previewTab === 'film'
          ? 'film'
          : 'sandbox'
        : live
          ? 'call'
          : 'home';
  // Two changes carry their own exit, so the next screen comes in at once: the consent dialog
  // closing over the studio as a call starts, and the orb's exhale as a call ends.
  const stage = useStage(screen, (from, to) =>
    (from === 'home' && to === 'call') || (from === 'call' && to === 'reflection')
      ? 0
      : SCREEN_EXIT_MS,
  );
  const shownOnce = useRef(false);
  useLayoutEffect(() => {
    if (shownOnce.current) window.scrollTo({ top: 0, behavior: 'instant' });
    shownOnce.current = true;
  }, [stage.shown]);

  // Back from Stripe: say what happened, drop the marker from the address, and fetch the new plan.
  useEffect(() => {
    const result = new URLSearchParams(location.search).get('billing');
    if (!result) return;
    history.replaceState(null, '', location.pathname);
    if (result === 'success') setDialog('pricing');
    void account.refresh();
  }, []);
  // From the pricing page: /?plans=open|month|year opens Plans with that billing period chosen.
  const [plansInterval, setPlansInterval] = useState<'month' | 'year'>('month');
  useEffect(() => {
    const choice = new URLSearchParams(location.search).get('plans');
    if (!choice) return;
    history.replaceState(null, '', location.pathname);
    if (choice === 'year') setPlansInterval('year');
    setDialog('pricing');
  }, []);
  useEffect(() => {
    let cancelled = false;
    void account.refresh();
    void (async () => {
      try {
        // A one-use email token must not be redeemed twice by StrictMode or remounts.
        callbackResult.current ??= handleAuthCallback();
        const result = await callbackResult.current;
        if (cancelled) return;
        if (result?.type === 'invite') {
          access.setCallback({ type: 'invite', token: result.token });
          setDialog('access');
        } else if (result?.type === 'recovery') {
          access.setCallback({ type: 'recovery' });
          setDialog('access');
        } else {
          // Restores the session's refresh; the status below comes from the server either way.
          await getUser().catch(() => null);
          if (!cancelled) await account.refresh();
        }
      } catch {
        if (!cancelled)
          setError(
            'That invitation or reset link couldn’t be opened. If you already set a password, open Your access to sign in. Otherwise ask your organiser for a fresh link.',
          );
      }
    })();
    const unsubscribe = onAuthChange(event => {
      setAuthEpoch(value => value + 1);
      if (event === 'logout') {
        setDialog(null);
        void controller.stop('You signed out.', false);
      }
      if (!account.signingIn()) void account.refresh();
    });
    const hide = () => {
      if (document.hidden)
        void controller.stop('Your conversation ended when you left Tsuko.', false);
      else void account.refresh();
    };
    const leave = () => {
      void controller.stop('Your conversation ended when you left Tsuko.', false);
    };
    const offline = () => {
      setOnline(false);
      void controller.stop('You went offline. Your conversation has ended.', false);
    };
    const connected = () => {
      setOnline(true);
      void account.refresh();
    };
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', leave);
    window.addEventListener('offline', offline);
    window.addEventListener('online', connected);
    return () => {
      cancelled = true;
      unsubscribe();
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', connected);
    };
  }, [controller]);
  useEffect(() => {
    if (session.phase !== 'ended') return;
    setDialog(null);
    void account.refresh();
  }, [session.phase]);
  // A call that connects shows its orb, whatever was scrolled to reach Call Tsuko.
  useEffect(() => {
    if (session.phase === 'active') window.scrollTo({ top: 0, behavior: 'instant' });
  }, [session.phase]);
  useEffect(() => {
    if (!historyDirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [historyDirty]);

  async function checkConnection() {
    setConnectionCheck('');
    setConnectionReport(null);
    setCheckingConnection(true);
    setDialog('connection');
    try {
      setConnectionReport(
        await api<ConnectionReport>('voice-check', undefined, AbortSignal.timeout(40_000)),
      );
    } catch (e) {
      setConnectionCheck(failureMessage(e, 'The check could not be completed.'));
    } finally {
      setCheckingConnection(false);
    }
  }
  function closeDialog() {
    if ((dialog === 'history' || dialog === 'ideas') && historyDirty) {
      setConfirmClose(true);
      return;
    }
    setDialog(null);
    access.reset();
    setConfirmClose(false);
  }
  /** The way into a call: sign in or check access when needed, otherwise the consent dialog. */
  function primary() {
    setError('');
    if (!status && !account.failed) return;
    if (!status?.ready) {
      setDialog('access');
      return;
    }
    if (session.needsReload) return;
    if ((status.availability?.blockedReason as string) === 'monthly_allowance_used') {
      setDialog('pricing');
      return;
    }
    if (!status.signedIn || !status.invited || status.availability?.blockedReason) {
      setDialog('access');
      return;
    }
    setDialog('consent');
  }
  function sharp() {
    if (!session.sharp) {
      setDialog('sharp');
      return;
    }
    try {
      controller.sharp(false);
    } catch {
      setError('That mode change didn’t reach Tsuko.');
    }
  }
  function home() {
    if (live) return;
    transition(() => {
      controller.reset();
      setPreview(false);
      setError('');
    }, 'home');
  }
  function openPreview() {
    transition(() => {
      setPreview(true);
      setPreviewTab('film');
    }, 'preview');
  }

  const shownDialog = dialog ?? closingDialog;
  const titles: Record<Dialog, string> = {
    history: 'Your conversations',
    ideas: 'Your ideas',
    pricing: 'Plans',
    access:
      access.callback?.type === 'recovery'
        ? 'Reset your password'
        : access.callback
          ? pilot
            ? 'Your pilot invitation'
            : 'Your invitation'
          : status?.signedIn
            ? 'Your access'
            : 'Sign in',
    privacy: 'Privacy & boundaries',
    install: 'Keep Tsuko close',
    consent: 'Before we begin',
    sharp: 'A sharper edge?',
    transcript: 'Live transcript',
    about: 'A little friction. Better thinking.',
    connection: 'Check voice connection',
    reports: 'Reports',
  };

  function renderScreen(name: Screen) {
    switch (name) {
      case 'reflection':
        return (
          <Reflection
            session={session}
            line={line}
            onOpenHistory={() => setDialog('history')}
            onHome={home}
            onError={setError}
          />
        );
      case 'film':
        return (
          <FilmPreview
            active={!dialog}
            pilot={pilot}
            talkDisabled={!status && !account.failed}
            onBack={home}
            onExplore={() => transition(() => setPreviewTab('interactive'), 'preview')}
            onTalk={() => {
              if (!status?.ready) {
                setDialog('access');
                return;
              }
              transition(() => setPreview(false), 'home');
              primary();
            }}
          />
        );
      case 'sandbox':
        return (
          <Sandbox
            sandbox={sandbox}
            stateLabel={stateLabel}
            accent={accent}
            marks={status?.marks ? demoReached : null}
            latestMark={
              demoLatest && sandbox.sequence.elapsed - demoLatest.at < MARK_MOMENT_SECONDS
                ? demoLatest
                : null
            }
            onWatchExample={() => transition(() => setPreviewTab('film'), 'preview')}
            onHome={home}
          />
        );
      case 'call':
        return (
          <CallRoom
            session={session}
            orbState={orbState}
            stateLabel={stateLabel}
            level={controller.audioLevel}
            bands={controller.audioBands}
            ignite={ignite}
            closing={closing}
            accent={accent}
            latestMark={markIsNew ? latestMark : null}
            cue={cue}
            onCancel={() => void controller.stop('Connection cancelled.')}
            onEnd={() => void controller.stop()}
            onMute={() => controller.mute()}
            onSharp={sharp}
            onTranscript={() => setDialog('transcript')}
          />
        );
      case 'home':
        return (
          <Home
            status={status}
            statusError={account.failed}
            perPerson={perPerson}
            canTalk={canTalk}
            startLabel={startLabel}
            startDisabled={startDisabled}
            orbStarts={online && !session.needsReload && Boolean(status || account.failed)}
            chosen={chosen}
            onChoose={setChosen}
            onStart={primary}
            onPreview={openPreview}
            onPrivacy={() => setDialog('privacy')}
          />
        );
    }
  }
  // A screen that is leaving keeps what it showed: the state behind it may already have moved on.
  const held = useRef<ReactElement | null>(null);
  const scene = stage.leaving && held.current ? held.current : renderScreen(stage.shown);
  if (!stage.leaving && stage.shown === screen) held.current = scene;
  const leaving = stage.leaving
    ? depth[screen] > depth[stage.shown]
      ? 'forward'
      : 'back'
    : undefined;

  return (
    <div
      className={`app-shell ${['home', 'reflection'].includes(stage.shown) ? 'at-home' : 'in-conversation'}${stage.shown === 'home' ? ' is-home' : ''}`}
      data-sharp={!preview && session.sharp ? 'true' : undefined}
    >
      <AmbientLight
        home={stage.shown === 'home'}
        subdued={!!dialog || (preview && previewTab === 'film')}
        mood={
          inStudio
            ? { idle: 0, listening: 0.4, thinking: 0.7, speaking: 1, muted: -1 }[orbState]
            : 0
        }
        sharp={!preview && session.sharp}
      />
      <main className="main-panel" id="main" data-leaving={leaving}>
        <header className={`topbar${scrolled ? ' is-scrolled' : ''}`}>
          <button className="wordmark" onClick={home} aria-label="Tsuko home">
            tsuko
          </button>
          <nav className="studio-nav" aria-label="Main navigation">
            <button
              className="nav-studio"
              aria-current={!dialog ? 'page' : undefined}
              disabled={live}
              onClick={home}
            >
              Studio
            </button>
            <button
              disabled={live}
              onClick={() => setDialog(status?.signedIn ? 'history' : 'access')}
              aria-label="Your conversations"
            >
              <Icon name="history" />
              <span>Conversations</span>
            </button>
            <button
              disabled={live}
              onClick={() => setDialog(status?.signedIn ? 'ideas' : 'access')}
              aria-label="Your ideas"
            >
              <Icon name="compass" />
              <span>Ideas</span>
            </button>
          </nav>
          <button className="account-button" onClick={() => setDialog('access')}>
            <span>{status?.signedIn ? 'Signed in' : 'Sign in'}</span>
            <Icon name="arrow" size={16} />
          </button>
        </header>
        {session.needsReload && (
          <div className="notice" role="status">
            Close and reopen Tsuko before starting another call. The last call didn’t confirm it
            closed.
          </div>
        )}
        {!online && (
          <div className="notice" role="status">
            You’re offline. Reconnect to use voice.
          </div>
        )}
        {displayedError && (
          <div className="error-message" role="alert">
            <div>
              {displayedError}
              {!error && session.errorDetail && (
                <details className="error-detail">
                  <summary>Technical details</summary>
                  <code>{session.errorDetail}</code>
                </details>
              )}
            </div>
            <button
              onClick={() => {
                setError('');
                if (!live) controller.reset();
              }}
              aria-label="Dismiss message"
            >
              <Icon name="close" size={16} />
            </button>
          </div>
        )}
        {displayedError && !live && status?.signedIn && status.invited && (
          <div className="error-actions">
            <button
              className="text-button"
              disabled={checkingConnection}
              onClick={() => void checkConnection()}
            >
              Check voice connection
            </button>
            <button
              className="text-button"
              onClick={() => {
                setError('');
                controller.reset();
                openPreview();
              }}
            >
              Watch an example
            </button>
          </div>
        )}

        {scene}

        <footer>
          <span>An AI coach. A human decision.</span>
          <div>
            <button onClick={() => setDialog('about')}>The approach</button>
            {status?.billing && <button onClick={() => setDialog('pricing')}>Plans</button>}
            <button onClick={() => setDialog('privacy')}>Privacy</button>
            <a href={sitePage('/support/')} target="_blank" rel="noopener">
              Help
            </a>
            {!native && <button onClick={() => setDialog('install')}>Add to Home Screen</button>}
          </div>
        </footer>
      </main>

      {shownDialog && (
        <Modal
          key={shownDialog}
          closing={!dialog}
          onClosed={() => setClosingDialog(null)}
          title={titles[shownDialog]}
          close={closeDialog}
        >
          {confirmClose && (
            <Confirm className="unsaved-close" label="Unsaved changes">
              <h3>Keep your thought.</h3>
              <p>
                {shownDialog === 'ideas'
                  ? 'This idea has unsaved changes. Save it before closing if you want to keep it.'
                  : 'Your note has unsaved changes. Save or download your draft before closing if you want to keep it.'}
              </p>
              <div className="history-actions">
                <button
                  className="secondary-button"
                  onClick={() => {
                    setConfirmClose(false);
                    setHistoryDirty(false);
                    setDialog(null);
                  }}
                >
                  Discard draft
                </button>
                <button className="text-button" onClick={() => setConfirmClose(false)}>
                  Keep editing
                </button>
              </div>
            </Confirm>
          )}
          {shownDialog === 'history' &&
            (status?.signedIn ? (
              <History
                key={authEpoch}
                onDirtyChange={setHistoryDirty}
                initialSessionId={
                  session.phase === 'ended' ? (session.sessionId ?? undefined) : undefined
                }
              />
            ) : (
              <>
                <p>Sign in to access your saved conversations.</p>
                <button className="primary-button" onClick={() => setDialog('access')}>
                  Sign in
                </button>
              </>
            ))}
          {shownDialog === 'ideas' &&
            (status?.signedIn ? (
              <Ideas
                key={authEpoch}
                onDirtyChange={setHistoryDirty}
                canTalk={!live}
                onTalk={starter => {
                  setHistoryDirty(false);
                  setDialog(null);
                  if (stage.shown !== 'home') home();
                  setChosen(starter);
                }}
              />
            ) : (
              <>
                <p>Sign in to keep track of your ideas.</p>
                <button className="primary-button" onClick={() => setDialog('access')}>
                  Sign in
                </button>
              </>
            ))}
          {shownDialog === 'pricing' && (
            <Pricing
              status={status}
              onSignIn={() => setDialog('access')}
              initialInterval={plansInterval}
            />
          )}
          {shownDialog === 'access' && (
            <Access
              access={access}
              status={status}
              pilot={pilot}
              perPerson={perPerson}
              canSignUp={canSignUp}
              live={live}
              checkingConnection={checkingConnection}
              onOpen={setDialog}
              onCheckConnection={() => void checkConnection()}
              onWatchExample={() => {
                closeDialog();
                openPreview();
              }}
            />
          )}
          {shownDialog === 'reports' && <Reports />}
          {shownDialog === 'connection' && (
            <ConnectionStatus
              report={connectionReport}
              error={connectionCheck}
              checking={checkingConnection}
              retry={() => void checkConnection()}
            />
          )}
          {shownDialog === 'install' && <Install />}
          {shownDialog === 'about' && <About />}
          {shownDialog === 'privacy' && <Privacy pilot={pilot} />}
          {shownDialog === 'consent' && (
            <Consent
              perPerson={perPerson}
              online={online}
              chosen={chosen}
              language={language}
              onLanguage={setLanguage}
              onStart={(saveText, halfDuplex) => {
                setDialog(null);
                void controller.start(language, saveText, Boolean(status?.marks), halfDuplex);
              }}
            />
          )}
          {shownDialog === 'sharp' && (
            <SharpConsent
              onAccept={() => {
                try {
                  controller.sharp(true);
                  setDialog(null);
                } catch {
                  setError('That mode change didn’t reach Tsuko.');
                  setDialog(null);
                }
              }}
              onDecline={() => setDialog(null)}
            />
          )}
          {shownDialog === 'transcript' && <Transcript session={session} />}
        </Modal>
      )}
    </div>
  );
}
