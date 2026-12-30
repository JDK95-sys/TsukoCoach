# Tsuko

**Bring ambition. Expect pushback.**

An open-source conversational business coach and sparring partner powered by ElevenLabs. Think out loud, challenge assumptions and turn the next decision into something you can test. Run it in your own environment, with your own agent, model, voice and usage limits.

[![Licence: Apache 2.0](https://img.shields.io/badge/licence-Apache%202.0-0593c6)](LICENSE) [![Node 24](https://img.shields.io/badge/Node-24-0593c6)](.nvmrc)

[Try the local demo](#quick-start) · [Run live voice](#run-your-own-instance) · [Configure the agents](agents/README.md) · [Build for iPhone](docs/IOS.md)

![Tsuko's studio: the living orb, four marks and the start button](docs/media/hero.webp)

## What you can do

- **Brainstorm out loud.** Explore a business idea, compare strategic options, prepare a difficult decision or work through an AI use case.
- **Invite pushback.** Tsuko asks what you might have skipped, distinguishes evidence from assumption, and offers a sharper approach. Sharp mode adds an optional dose of wit, not personal criticism.
- **Leave with something actionable.** Each conversation lasts up to ten minutes. Aim for four marks: Goal, Weak spot, Better plan and Test. The optional silent referee tracks those marks, and the closing brief helps you decide your next move.
- **Keep your work under your own account.** Opt in to save text transcripts for 14 days, add decision notes, download or delete them, and keep an editable idea tracker. No automatic memory between calls; no audio recording by the app. Providers have separate data-handling settings.

Tsuko is AI, not a human advisor, and can be wrong. Use fictional or public examples, not confidential records or sensitive information. The code is free under Apache 2.0; your own hosting, voice usage and model providers may charge you. No shared Tsuko service or subscription is required.

## See it in action

<table>
<tr>
<td width="40%" valign="top">
<img src="docs/media/demo.webp" alt="A scripted example call: a founder wants AI to blame churn on slow support, and Tsuko asks why the other ten customers left" width="100%">
</td>
<td valign="top">

**A scripted example call, with a fictional business case.** A founder wants an AI-written board update to say slow support drove churn. Two exit interviews mentioned it; twelve customers left. Tsuko asks about the other ten.

The orb responds to the voice: it listens, thinks and speaks. Captions rise word by word, and the progress bar tracks the call's chapters.

[Watch the full narrated film (1:40, with sound)](public/media/tsuko-voice-film-web-v8.mp4)

The same session ships inside the app as a silent interactive sandbox. No microphone, account or provider key is needed for either demo.

</td>
</tr>
</table>

### From ambition to experiment

![Five moments of the example call: the ambition, the question, a better prompt, the test and the closing brief](docs/media/storyboard.webp)

### On the phone

![Tsuko on an iPhone: the studio, Tsuko's question, the closing brief and the consent step](docs/media/screens.webp)

The same web app can be added to your Home Screen, or built for iOS using Capacitor. The source for the native app is included; this is not a link to a published App Store app.

## Quick start

Install [Node.js 24](https://nodejs.org/) and Git, then run:

```sh
git clone https://github.com/JDK95-sys/TsukoCoach.git
cd TsukoCoach
npm ci
npm run build
npx vite preview --host 127.0.0.1 --port 8888
```

Open <http://localhost:8888>. With no settings at all you can explore the studio, watch the narrated example and try the silent sandbox. This is a local preview of the built interface, not the live voice server. To develop with Vite and the Netlify local runtime, run `npm run dev` instead and open <http://localhost:5173>. Live voice requires the next steps because the signed conversation URLs and sign-in depend on the deployed server.

## Run your own instance

You need your own GitHub, Netlify and ElevenLabs accounts. Your API key stays in server-side environment variables, never in the browser or source code. Start with invite-only access and low usage limits for a personal instance.

1. **Fork the repository.** Use GitHub's Fork button, or create a copy of the Apache-licensed source in your own repository.
2. **Create your voice agent.** In your ElevenLabs workspace, follow [the agent setup guide](agents/README.md). Copy the system prompt and first message, select your voice and model, enable [signed-URL authentication](https://elevenlabs.io/docs/eleven-agents/customization/authentication), and match the 600-second call limit. The second text-only referee agent is optional. Note your own agent IDs and create a restricted API key with ElevenAgents write access.
3. **Prepare your privacy and terms.** These templates describe the app, not legal guarantees for your instance. Set the actual model providers, processing locations, retention settings, publisher and applicable terms. Adapt [`pages/privacy.html`](pages/privacy.html), [`pages/terms.html`](pages/terms.html) and the pre-call disclosure in [`src/Dialogs.tsx`](src/Dialogs.tsx); update [`src/consent.ts`](src/consent.ts) if the consent changes. Commit these edits to your fork before allowing live calls. Check provider terms and configure recording and retention in ElevenLabs. Do not share confidential information just because you own the instance.
4. **Deploy your fork to Netlify.** [Import an existing repository](https://docs.netlify.com/start/quickstarts/deploy-from-repository/). The included `netlify.toml` sets the build command (`npm run build`) and publish directory (`dist`). Functions, Blobs and scheduled cleanup deploy with the app.
5. **Configure Identity.** [Enable Netlify Identity](https://docs.netlify.com/manage/security/secure-access-to-sites/identity/get-started/) on your deployed site. For a personal instance select invite-only registration, invite yourself and accept the invitation. If you choose open registration, users must confirm their email address. See [registration and login](https://docs.netlify.com/manage/security/secure-access-to-sites/identity/registration-login/).
6. **Set your environment variables.** In [Netlify environment variables](https://docs.netlify.com/build/functions/environment-variables/), enter the following (substitute your own values; mark the API key as secret). Set the ElevenLabs values for Functions, the two public contact values for Builds, and the remaining `TSUKO_` runtime settings for Functions. Redeploy after setting or changing them.

   ```dotenv
   ELEVENLABS_API_KEY=your_secret_key
   ELEVENLABS_AGENT_ID=your_voice_agent_id
   ELEVENLABS_REFEREE_AGENT_ID=off
   TSUKO_ACCESS=members
   TSUKO_VOICE_ENABLED=true
   TSUKO_CALLS_PER_PERSON=3
   TSUKO_CALLS_PER_DAY=3
   TSUKO_CALLS_AT_ONCE=1
   TSUKO_PUBLISHER=Your name
   TSUKO_SUPPORT_EMAIL=you@example.com
   ```

   Replace `off` with your own referee ID if you configured one. If you use it, set its independent provider limits too. Do not put actual API keys in the committed `.env.example`, a `VITE_` variable, or any public text. Confirm your provider limits before enabling voice.

7. **Make your first call.** Open your own Netlify site, sign in, and go to **Your access → Check voice connection**. It checks the signed-URL setup without starting a call. Then select **Begin a conversation**, read the consent step, choose whether to save text, and grant microphone access. Try a fictional idea and check that your own provider accounts record the usage.

For local development, copy `.env.example` to `.env` and set your values; local development can show the full interface, but use the deployed site for the authenticated end-to-end voice flow. For the iPhone app, follow [`docs/IOS.md`](docs/IOS.md).

## Configuration

Every variable is listed in [`.env.example`](.env.example). Secrets must stay on the server.

| Variable | Scope | Purpose |
| --- | --- | --- |
| `ELEVENLABS_API_KEY` | Functions, secret | Issues one short-lived signed conversation URL per call. Needs ElevenAgents write access. |
| `ELEVENLABS_AGENT_ID` | Functions | Your voice agent. |
| `ELEVENLABS_BRANCH_ID`, `ELEVENLABS_VERSION_ID` | Functions | Optional: pin your agent's branch and version. |
| `ELEVENLABS_REFEREE_AGENT_ID` | Functions | Your optional referee. Empty or `off` runs calls without marks. |
| `TSUKO_VOICE_ENABLED` | Functions | `true` allows calls. Anything else pauses new calls; history stays available. |
| `TSUKO_ACCESS` | Functions | `members` (every confirmed account) or `pilot` (the default in code: invited accounts with the `pilot` role, invite-only registration, until `TSUKO_PILOT_ENDS_AT`). |
| `TSUKO_PILOT_ENDS_AT` | Functions | When calls close, as an ISO date. Required in pilot mode. |
| `TSUKO_CALLS_PER_PERSON`, `TSUKO_CALLS_PER_DAY`, `TSUKO_CALLS_AT_ONCE` | Functions | Members-mode limits: none per person, 20 a day and 2 at once by default. Choose lower limits for personal use. |
| `TSUKO_PUBLISHER`, `TSUKO_SUPPORT_EMAIL` | Builds | Your name and contact address on `/privacy/`, `/terms/` and `/support/`. |
| `VITE_SITE_ORIGIN`, `TSUKO_SITE_URL` | Builds | Your deployed site's address, for the iOS app only. |

**Roles:** `admin` reads problem reports under Your access → Reports. `reviewer` bypasses app limits for App Review; only assign it when needed. `pilot` grants calls in pilot mode. The recommended personal configuration is members mode with invite-only Identity and no reviewer role.

**Keep spending under control.** The app holds a place when a call is started and only counts a call when it connects. App-level limits are not a hard provider spending cap: set the provider's own daily and concurrent limits, disable bursting where available, review account usage and set `TSUKO_VOICE_ENABLED=false` to pause new calls. Providers may charge for failed attempts or model usage as well as connected voice time.

**Control your data.** The app does not record audio and adds no analytics. Saved transcripts and decision notes expire after 14 days; users may download or delete them sooner. Tracked ideas persist until the user deletes them or their account. Authorised operators can access stored data; it is not end-to-end encrypted. The actual provider retention settings, processing locations and costs depend on your setup.

## Development

```sh
npm run dev        # the app with the functions and Blobs emulated locally
npm run build      # type check, build, third-party notices and the static pages
npm test           # unit tests
npm run test:ui    # browser tests against the built site (run `npm run build` and `npx playwright install chromium` first)
npm run format     # Prettier
```

The browser tests simulate Identity, the API and the ElevenLabs sockets; they never call a real agent. CI (`.github/workflows/web.yml`) runs the format check, build, unit tests and browser tests on every pull request.

## How it works

| Part | What it does |
| --- | --- |
| **Web app** (`src/`) | React 19 and TypeScript, built by Vite. One page: the studio, the call room, the end screen, dialogs, a narrated example film and a silent sandbox that replays it. Two WebGL layers draw the orb (`Orb.tsx`) and the soft ambient light behind it (`AmbientLight.tsx`). |
| **Voice** | An ElevenLabs agent (`ELEVENLABS_AGENT_ID`) speaks and listens through a pinned copy of the ElevenLabs widget (`public/vendor/`, adapted by `scripts/build-widget.mjs`, driven by `src/session.ts` and `src/voice-widget.ts`). The server hands out one short-lived signed URL per call. |
| **The four marks** | A second, text-only ElevenLabs agent, the referee (`ELEVENLABS_REFEREE_AGENT_ID`), reads the call's transcript and replies with the marks reached (`src/referee.ts`, `/api/referee`). It never speaks. If it's unavailable, the call goes on without marks. |
| **Server** (`netlify/functions/`) | Netlify Functions for status, call tickets, the referee, saved conversations, idea tracking, feedback, problem reports, the operators' report list, account deletion, a private voice check and a daily cleanup. Shared logic lives in `_shared/`. |
| **Accounts** | Netlify Identity. The website signs in with cookies; the iOS app signs in with gotrue-js and sends a bearer token, which the functions accept only from `capacitor://localhost` (`src/auth.ts`, `_shared/app-origin.ts`). |
| **Storage** | Netlify Blobs, one strongly consistent record (`pilot-v1`) holding counts, session records, opt-in transcripts, notes, feedback and reports. Per-session records expire after 14 days. The separate idea shelf stays until the user deletes ideas or their account. Production and previews use separate stores. |
| **iOS** (`ios/`, `capacitor.config.ts`) | The built site runs inside the app from `capacitor://localhost`, with native loudspeaker routing for calls, keep-awake, haptics, the share sheet, status bar and launch screen (`src/native.ts`, `ios/App/App/AudioRoute.swift`). CI builds it on every change to the app or to the web app it bundles (`.github/workflows/ios.yml`). |

## Project map

| Path | Purpose |
| --- | --- |
| `src/App.tsx` | Composition root: which screen shows, dialogs, call lifecycle wiring |
| `src/Home.tsx`, `src/CallRoom.tsx`, `src/Reflection.tsx` | The studio, the live call and the end screen |
| `src/CallParts.tsx`, `src/TranscriptLine.tsx` | What the call shares with the sandbox (Sharp switch, presence line, mute button, titles that rise word by word) and with saved conversations and reports (a transcript line) |
| `src/Sandbox.tsx`, `src/PreviewSequence.tsx`, `src/FilmPreview.tsx`, `src/demo-script.ts` | The silent sandbox and the narrated film, both from one scripted example session |
| `src/Marks.tsx`, `src/referee.ts`, `src/starters.ts` | The four marks, the score, the referee connection, starting lines and the challenge deck |
| `src/Access.tsx`, `src/account.ts`, `src/auth.ts` | Sign-in, invitations, password reset, sign-up, sign-out and account deletion |
| `src/Dialogs.tsx`, `src/Modal.tsx`, `src/Icon.tsx` | Dialog contents (consent, privacy, approach, install, Sharp mode, transcript), the dialog frame and icons |
| `src/History.tsx`, `src/DecisionNote.tsx`, `src/Reports.tsx`, `src/ConnectionStatus.tsx` | Saved conversations and notes, the operators' reports, the voice check |
| `src/session.ts`, `src/voice-cues.ts`, `src/voice-widget.ts`, `src/audio-output.ts`, `src/history-recorder.ts` | The call controller, the voice cues it keeps out of the transcript, the widget adapter, speaker routing and transcript saving |
| `src/api.ts`, `src/signals.ts`, `src/limits.ts`, `src/history-types.ts`, `src/report-reasons.ts`, `src/consent.ts` | The API client and the deadlines every request gets, and what the app and the functions share: the call's length and the pilot's limits, saved conversations and notes with their limits, the report reasons and the consent step's version |
| `src/main.tsx`, `src/native.ts`, `src/typeset.ts`, `src/time.ts` | Start-up and the service worker, the iOS app's native touches, typographic quotes, Brussels time |
| `src/Orb.tsx`, `src/AmbientLight.tsx`, `src/motion.ts`, `src/speech.ts` | WebGL orb and ambient background light, motion helpers (screens that leave on a beat, reveals, view transitions), the sandbox's simulated voice |
| `src/layout.css`, `src/motion.css`, `src/theme.css`, `src/marks.css` | Styles, loaded in that order: layout, motion, the visual system (colour, glass and type) and the four marks |
| `netlify/functions/` | API endpoints; `_shared/` holds quotas, sessions, history, Identity and the CORS guard |
| `pages/`, `scripts/build-pages.mjs` | The public privacy policy, terms of use and help pages |
| `scripts/build-widget.mjs`, `scripts/check-provider-build.ts` | The pinned widget adapter, and a non-blocking provider check during Netlify builds |
| `scripts/build-notices.ts`, `scripts/widget-licenses.mjs` | `/third-party-notices.txt`, which the build writes with the licence of everything the site and the app ship, and the licences of the libraries inside the pinned widget (`public/vendor/ElevenLabs-THIRD-PARTY.txt`), which `widget-licenses.mjs` regenerates when the widget changes |
| `scripts/ios-*.mjs`, `ios/`, `capacitor.config.ts` | The iOS project and its sync and icon scripts; the sync also writes the live-site fallback shell into the ignored `app-shell/` |
| `test/`, `test/ui/` | Unit tests and browser tests |
| `agents/` | The two ElevenLabs agents' prompts and settings |
| `.github/workflows/` | CI: `web.yml` checks every change to the web app, `ios.yml` builds the iOS app with optional TestFlight upload on explicit workflow dispatch |

## Licence

Tsuko's code is licensed under the [Apache License 2.0](LICENSE). Third-party code keeps its own licence: see [`NOTICE`](NOTICE), [`docs/THIRD_PARTY.md`](docs/THIRD_PARTY.md) and `public/vendor/`.

The licence covers the code, not the name. "Tsuko", its logo and the orb mark identify the original project. If you run a copy in public, give it your own name and look.
