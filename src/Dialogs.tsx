import { useState } from 'react';
import type { SessionState } from './session';
import type { Starter } from './starters';
import { Icon } from './Icon';
import { HISTORY_DAYS } from './history-types';
import { CALL_MINUTES, spell } from './limits';
import { sitePage } from './native';
import { TranscriptLine } from './TranscriptLine';

export function About() {
  return (
    <>
      <p className="modal-display">
        Good ideas can
        <br />
        handle a question.
      </p>
      <p>
        Tsuko is a voice coach for people turning ambition into decisions. Bring a business idea,
        strategic choice, assumption or AI use case. Work through it out loud.
      </p>
      <div className="about-item">
        <h3>Get specific.</h3>
        <p>What are you trying to change, and for whom?</p>
      </div>
      <div className="about-item">
        <h3>Invite the difficult question.</h3>
        <p>Explore weak assumptions, trade-offs, evidence and where a human stays involved.</p>
      </div>
      <div className="about-item">
        <h3>Leave with a small next step.</h3>
        <p>Something concrete to test, with a way to judge whether it helped.</p>
      </div>
      <p className="small">
        Tsuko is AI and can be wrong. It does not certify GDPR or AI Act compliance, provide legal
        advice or replace professional judgement.
      </p>
    </>
  );
}

export function Install() {
  return (
    <>
      <p className="lead">
        Your next good question.
        <br />
        One tap away.
      </p>
      <ol className="install-steps">
        <li>
          <Icon name="compass" />
          <div>
            <strong>Open this page in Safari.</strong>
            <p>If you’re inside ChatGPT’s browser, open the link in Safari first.</p>
          </div>
        </li>
        <li>
          <Icon name="share" />
          <div>
            <strong>Tap Share.</strong>
            <p>Choose “Add to Home Screen”. You may need to scroll through the actions.</p>
          </div>
        </li>
        <li>
          <Icon name="plus" />
          <div>
            <strong>Keep “Open as Web App” on.</strong>
            <p>Tap Add. Tsuko will appear on your iPhone or iPad Home Screen.</p>
          </div>
        </li>
      </ol>
      <p className="small">
        Voice needs internet and microphone permission. Keep Tsuko open during the conversation.
      </p>
    </>
  );
}

export function Privacy({ pilot }: { pilot: boolean }) {
  return (
    <>
      <p className="modal-display">
        Be candid.
        <br />
        Keep it fictional.
      </p>
      <h3>What you share</h3>
      <p>
        Use fictional or public examples only. Do not share employee records, client information,
        passwords, health data or confidential documents.
      </p>
      <h3>How voice works</h3>
      <p>
        Your voice and conversation are processed by ElevenLabs, which runs the voice, and by the
        language model configured by your operator, such as Anthropic’s Claude or Google Gemini.
        Hosting and sign-in are provided by Netlify. When the four marks are on, the text also goes
        to an optional second ElevenLabs agent and its configured model, which only checks which
        marks were reached. It never speaks. This is not a promise of professional confidentiality,
        zero retention or EU-only processing. See the privacy policy for the providers and settings
        of this instance.
      </p>
      <h3>What this app keeps</h3>
      <p>
        Text history is optional. You can also add your own decision notes to a saved conversation;
        these have the same expiry and are not sent to the voice agent. If you choose to save text
        before a call, the app sends text snapshots to your account during the session and at the
        end. You can read, download and delete saved transcripts and notes in Your conversations.
        They become unavailable after {HISTORY_DAYS}&nbsp;days and are removed at the next daily
        cleanup. Interrupted connections may leave a partial transcript. If saving is off, text
        stays in browser memory and clears when the session ends. The four marks and their short
        summaries stay on the end screen until you leave it. Ideas you add in Your ideas, and what
        you write at their marks, stay until you delete them or your account; they are never sent to
        the voice agent unless you deliberately bring an idea into a call. This app does not record
        audio. Sign-in uses Netlify Identity cookies and browser storage. Signing out clears the
        local sign-in session.
      </p>
      <p>
        We store a hashed account identifier, call counts, random session IDs with the consent you
        gave for each call, optional feedback and problem reports, the text transcripts you choose
        to save, any decision notes you add and the ideas you track. Authorised service operators
        may access stored data; this is not end-to-end encrypted. Session records, feedback and
        reports are removed after {HISTORY_DAYS}&nbsp;days at the next daily cleanup.{' '}
        {pilot &&
          `Pilot usage counts are removed ${HISTORY_DAYS}\u00a0days after the pilot closes. `}
        Netlify account records and infrastructure logs have separate retention.
      </p>
      <h3>Your choices</h3>
      <p>
        Tsuko is for adults aged 18 or older. We add no advertising trackers, analytics or session
        replay, and use system fonts. Feedback, reports and saving text are optional. Deleting app
        history does not delete separate provider records or files you downloaded.{' '}
        {pilot
          ? 'Contact the person who invited you for questions or the current provider terms.'
          : 'For questions or the current provider terms, see Help & contact.'}{' '}
        You can delete your account and everything saved with it yourself under Your access. The
        example is a pre-recorded film, and the tour of the interface is scripted. Neither uses your
        microphone.
      </p>
      <p className="small">
        <a href={sitePage('/privacy/')} target="_blank" rel="noopener">
          Full privacy policy <span aria-hidden="true">↗</span>
        </a>{' '}
        ·{' '}
        <a href={sitePage('/terms/')} target="_blank" rel="noopener">
          Terms of use <span aria-hidden="true">↗</span>
        </a>{' '}
        ·{' '}
        <a href={sitePage('/support/')} target="_blank" rel="noopener">
          Help &amp; contact <span aria-hidden="true">↗</span>
        </a>
      </p>
    </>
  );
}

type ConsentProps = {
  perPerson: number | null;
  online: boolean;
  chosen: Starter | null;
  language: 'en' | 'nl';
  onLanguage: (language: 'en' | 'nl') => void;
  onStart: (saveText: boolean, halfDuplex: boolean) => void;
};

/** What the person agrees to before a call, the language Tsuko speaks, and whether to save the text.
 *  A change to what it says needs a new CONSENT_VERSION (consent.ts). */
export function Consent({
  perPerson,
  online,
  chosen,
  language,
  onLanguage,
  onStart,
}: ConsentProps) {
  const [agreed, setAgreed] = useState(false);
  // Saving text is remembered on this device; private browsing or blocked storage keeps the default.
  const [saveText, setSaveText] = useState(() => {
    try {
      return localStorage.getItem('tsuko:save-text') === 'on';
    } catch {
      return false;
    }
  });
  function remember(value: boolean) {
    setSaveText(value);
    try {
      localStorage.setItem('tsuko:save-text', value ? 'on' : 'off');
    } catch {
      /* Preference stays for this session only. */
    }
  }
  // An experiment for a phone speaker, chosen for one call at a time and stored nowhere.
  const [halfDuplex, setHalfDuplex] = useState(false);
  return (
    <>
      <p className="modal-display">
        One idea.
        <br />
        {spell(CALL_MINUTES, true)} considered minutes.
      </p>
      <p>
        You’ll be speaking with AI. Your microphone audio is processed by ElevenLabs, which runs the
        voice, and the language model configured for this instance. If enabled, a second ElevenLabs
        agent and its configured model judge the four marks. Read the{' '}
        <a href={sitePage('/privacy/')} target="_blank" rel="noopener">
          privacy policy
        </a>{' '}
        for the specific providers and retention settings before continuing.
      </p>
      <p>
        Use fictional or public examples only. No confidential information, personal records or
        sensitive documents.
      </p>
      <p className="small">
        {perPerson !== null &&
          `Each account can have ${spell(perPerson)} conversation${perPerson === 1 ? '' : 's'} a day. `}
        A call counts toward your app allowance only once it connects. Your operator’s provider
        charges may differ. Sessions end after {spell(CALL_MINUTES)} minutes or when you leave
        Tsuko.
      </p>
      {chosen && (
        <div className="session-cue">
          <span className="eyebrow">Your opening line</span>
          <p>“{chosen.prompt}”</p>
          <span className="small">
            Try saying this when the conversation opens. You can take it in another direction.
          </span>
        </div>
      )}
      <div className="language-choice">
        <span id="language-label">Tsuko speaks</span>
        <div className="segmented" role="group" aria-labelledby="language-label">
          <button aria-pressed={language === 'en'} onClick={() => onLanguage('en')}>
            English
          </button>
          <button aria-pressed={language === 'nl'} onClick={() => onLanguage('nl')}>
            Nederlands
          </button>
        </div>
      </div>
      <label className="consent-check">
        <input
          type="checkbox"
          checked={agreed}
          onChange={event => setAgreed(event.target.checked)}
        />
        I’m 18 or older, understand this is AI, have read the privacy policy, agree that ElevenLabs
        and the configured model providers process my voice and words for this conversation, and
        will use fictional or public examples.
      </label>
      <label className="consent-check">
        <input
          type="checkbox"
          checked={saveText}
          onChange={event => remember(event.target.checked)}
        />
        Save my text transcript to my account for {HISTORY_DAYS}&nbsp;days (optional). Tsuko
        remembers this choice on this device.
      </label>
      <p className="small">
        You can download or delete saved text. No audio is saved by this app. Saving does not
        automatically give Tsuko memory of past sessions.
      </p>
      <label className="consent-check">
        <input
          type="checkbox"
          checked={halfDuplex}
          onChange={event => setHalfDuplex(event.target.checked)}
        />
        Pause my microphone while Tsuko speaks (experimental). Try it on a phone speaker if Tsuko
        keeps cutting itself off; while it’s on you can’t cut in.
      </label>
      <div className="modal-footer">
        <p className="next-steps">
          Next, allow the microphone if you’re asked. Then tap Call Tsuko to start talking.
        </p>
        <button
          className="primary-button"
          disabled={!agreed || !online}
          onClick={() => onStart(saveText, halfDuplex)}
        >
          Continue
          <Icon name="mic" />
        </button>
      </div>
    </>
  );
}

export function SharpConsent({
  onAccept,
  onDecline,
}: {
  onAccept: () => void;
  onDecline: () => void;
}) {
  return (
    <>
      <p className="modal-display">
        Roast the idea.
        <br />
        Respect the person.
      </p>
      <p>
        Tsuko may give your idea a brief, dry roast, then help you improve it. You can turn Sharp
        mode off at any time.
      </p>
      <button className="primary-button" onClick={onAccept}>
        Yes, challenge my idea
        <Icon name="arrow" />
      </button>
      <button className="text-button" onClick={onDecline}>
        Keep it constructive
      </button>
    </>
  );
}

export function Transcript({ session }: { session: SessionState }) {
  return (
    <>
      <p className="small">
        {session.history === 'off'
          ? 'Text history is off for this session.'
          : session.history === 'error'
            ? 'Saving text failed. Earlier autosaves may be available in Your conversations.'
            : 'Text history is on. Find saved text in Your conversations.'}{' '}
        Speech recognition can make mistakes.
      </p>
      {session.lines.length ? (
        session.lines.map(line => <TranscriptLine line={line} key={line.id} />)
      ) : (
        <p>The first words will appear here.</p>
      )}
    </>
  );
}
