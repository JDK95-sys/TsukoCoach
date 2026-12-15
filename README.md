# Tsuko

**Bring ambition. Expect pushback.**

![Tsuko's studio: the living orb, the four marks and the start button](docs/media/hero.webp)

Tsuko is a voice coach for people who want to use generative AI well. You talk an AI idea through out loud for up to ten minutes. Tsuko asks the question you skipped, keeps what you know apart from what you assume, and leaves you with one small step you can test. A call can reach four marks (a goal, its weak spot, a better plan and a test), and the end screen scores it.

It runs as a website on Netlify and as an iPhone app built from the same code with Capacitor. Licensed under Apache-2.0.

## See it in action

<table>
<tr>
<td width="40%" valign="top">
<img src="docs/media/demo.webp" alt="A scripted example call: a founder wants AI to blame churn on slow support, and Tsuko asks why the other ten customers left" width="100%">
</td>
<td valign="top">

**A scripted example call, with a fictional case.** A founder wants an AI-written board update to say slow support drove churn. Two exit interviews mentioned it; twelve customers left. Tsuko asks about the other ten.

The orb answers the voice: it listens, thinks and speaks. Captions rise word by word, and the progress bar tracks the call's chapters.

▶ [Watch the full narrated film (1:40, with sound)](public/media/tsuko-voice-film-web-v8.mp4)

The same session ships inside the app as a silent sandbox, so anyone can explore the interface without a microphone or an account.

</td>
</tr>
</table>

### How a call goes

![Five moments of the example call: the ambition, the question, a better prompt, the test and the closing brief](docs/media/storyboard.webp)

Every call aims for the four marks. A second, silent agent (the referee) reads the transcript and lights each one as it's reached. The call ends with a short brief: the goal, the risk, the next step and what's still unknown.

### On the phone

![Tsuko on an iPhone: the studio, Tsuko's question, the closing brief and the consent step](docs/media/screens.webp)

The studio, Tsuko's question mid-call, the closing brief, and the consent step before every call, which says plainly who processes the audio.

## Quick start

You need Node 24 (`.nvmrc`).

```sh
git clone <this repo> tsuko && cd tsuko
npm ci
npm run dev
```

Open http://localhost:5173. With no settings at all you get the full interface, the narrated example film and the silent sandbox that replays a session. Calls need the three things below.

## Running your own copy with live calls

Calls need accounts (Netlify Identity) and a voice agent (ElevenLabs), so they run on a deployed site.

1. **Create the agents.** In your ElevenLabs workspace, create the voice agent and, optionally, the referee, from [`agents/`](agents/README.md). Note their IDs and create an API key with ElevenAgents write access.
2. **Deploy to Netlify.** Push your copy to GitHub and import it in Netlify (Add new site → Import an existing project). `netlify.toml` sets the build; Functions, Blobs and the daily cleanup need no setup.
3. **Set the environment** (Site configuration → Environment variables), then redeploy:
   - `ELEVENLABS_API_KEY` (mark it secret) and `ELEVENLABS_AGENT_ID`
   - `ELEVENLABS_REFEREE_AGENT_ID` if you made the referee
   - `TSUKO_ACCESS=members` and `TSUKO_VOICE_ENABLED=true`
4. **Turn on Netlify Identity** in your Netlify project. Choose open or invite-only registration, sign up, and confirm your email.
5. **Call.** Sign in on your site and press Call Tsuko. Your access → Check voice connection tests the key and agent without starting a call.

For local calls, copy `.env.example` to `.env` and fill it in; sign-in still goes through your deployed site's Identity. For the iPhone app, see [`docs/IOS.md`](docs/IOS.md).

## Configuration

All settings are environment variables; [`.env.example`](.env.example) lists them. Secrets never go in the code or in a `VITE_` variable.

| Variable | Scope | Purpose |
| --- | --- | --- |
| `ELEVENLABS_API_KEY` | Functions, secret | Issues one short-lived signed conversation URL per call. Needs ElevenAgents write access. |
| `ELEVENLABS_AGENT_ID` | Functions | Your voice agent. |
| `ELEVENLABS_BRANCH_ID`, `ELEVENLABS_VERSION_ID` | Functions | Optional: pin the agent's branch and version. |
| `ELEVENLABS_REFEREE_AGENT_ID` | Functions | Your referee agent. Empty or `off` runs calls without marks. |
| `TSUKO_VOICE_ENABLED` | Functions | `true` allows calls. Anything else pauses new calls; history stays available. |
| `TSUKO_ACCESS` | Functions | `members` (every confirmed account) or `pilot` (the default in code: invited accounts with the `pilot` role, invite-only registration, until `TSUKO_PILOT_ENDS_AT`). |
| `TSUKO_PILOT_ENDS_AT` | Functions | When calls close, as an ISO date. Required in pilot mode. |
| `TSUKO_CALLS_PER_PERSON`, `TSUKO_CALLS_PER_DAY`, `TSUKO_CALLS_AT_ONCE` | Functions | Members-mode limits: none per person, 20 a day and 2 at once by default. |
| `TSUKO_PUBLISHER`, `TSUKO_SUPPORT_EMAIL` | Builds | Your name and contact address on `/privacy/`, `/terms/` and `/support/`. |
| `VITE_SITE_ORIGIN`, `TSUKO_SITE_URL` | Builds | Your deployed site's address, for the iOS app only. |
| `STRIPE_*` | Functions | Optional paid plans (`src/plans.ts`). Off unless all four are set. |

**Roles** (Netlify Identity → user → Roles): `admin` reads problem reports under Your access → Reports, `reviewer` is outside every limit (for App Review), `pilot` grants calls in pilot mode.

**Spending.** A call can last ten minutes, so `TSUKO_CALLS_PER_DAY` × 10 minutes is the most voice time a day can use. Also set the agents' own call limits in ElevenLabs as a second backstop.

**Before going public**, read and adapt `pages/privacy.html` and `pages/terms.html`: they describe the original service (EU processing, Belgian law) and must match yours. The app records no audio, adds no analytics, and keeps text only when someone chooses to save it, for 14 days.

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
| **Server** (`netlify/functions/`) | Netlify Functions for status, call tickets, the referee, saved conversations, feedback, problem reports, the operators' report list, account deletion, a private voice check and a daily cleanup. Shared logic lives in `_shared/`. |
| **Accounts** | Netlify Identity. The website signs in with cookies; the iOS app signs in with gotrue-js and sends a bearer token, which the functions accept only from `capacitor://localhost` (`src/auth.ts`, `_shared/app-origin.ts`). |
| **Storage** | Netlify Blobs, one strongly consistent record (`pilot-v1`) holding counts, session records, opt-in transcripts, notes, feedback and reports. Everything per session expires after 14 days. Production and previews use separate stores. |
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
| `.github/workflows/` | CI: `web.yml` checks every change to the web app, `ios.yml` builds the iOS app and uploads to TestFlight |

## Licence

Tsuko's code is licensed under the [Apache License 2.0](LICENSE). Third-party code keeps its own licence: see [`NOTICE`](NOTICE), [`docs/THIRD_PARTY.md`](docs/THIRD_PARTY.md) and `public/vendor/`.

The licence covers the code, not the name. "Tsuko", its logo and the orb mark identify the original project. If you run a copy in public, give it your own name and look.
