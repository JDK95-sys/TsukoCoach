# Tsuko on iOS

The iPhone app is a native shell built with [Capacitor 8](https://capacitorjs.com) around the same web app. It talks to your deployed site, so deploy the website first (see the README).

## How the app is built

- **The web app, bundled.** The iOS app carries the built site (`dist/`) and runs it from `capacitor://localhost`. App Review expects apps to be self-contained (guideline 2.5.2). Updating the app's screens therefore needs a new build, but the API and the voice agent change on the server as before.
- **Sign-in and API from the app** (`src/auth.ts`, `netlify/functions/_shared/app-origin.ts`):
  - Cookies from the site never reach the API from the app's origin. So the app signs in with gotrue-js against the site's Identity endpoint, keeps the session on the device, and sends the access token to the site's `/api` as a bearer header.
  - The functions accept that token only from `capacitor://localhost`, give that origin (and no other) CORS access, and verify the token with Identity exactly as they verify the cookie.
  - Netlify Identity already answers that origin (`Access-Control-Allow-Origin: *`, bearer preflight allowed). A CI step checks it, and the live `/api`, on every run.
  - The website is unchanged and keeps its cookies and same-origin checks.
  - Invitation and password-reset links open the website. People accept an invitation there, then sign in in the app.
- **Native parts** (`src/native.ts`, inactive in browsers):
  - The microphone prompt comes from iOS, using the reason in `Info.plist`. Capacitor grants the page's own capture request, so there's no second prompt.
  - Tsuko's voice goes to the loudspeaker during a call. The app's own `AudioRoute` plugin (`ios/App/App/AudioRoute.swift`, registered by `TsukoViewController`) asks iOS for that once the microphone is granted and gives it back when the call ends; headphones, Bluetooth, CarPlay and AirPlay are left alone. WebKit keeps its own audio session for the page's microphone, so only a call on a device shows whether this holds; without the plugin the call runs on whatever route iOS picks.
  - The screen stays awake for the whole call. A locked screen would end the call.
  - A haptic tap when a call connects and when it ends.
  - Light status bar text over the dark page, and a dark launch screen with the Tsuko sphere.
  - Transcript and note downloads open the iOS share sheet (Files, Notes, Mail), because a web view has nowhere to put a download.
  - The web-only "Add to Home Screen" instructions are hidden.
  - The Help link in the footer, the privacy notice's links and the sign-up form's links open the website's `/support/`, `/privacy/` and `/terms/` pages in Safari.
- **Account deletion inside the app.** Your access → Delete account removes saved conversations, notes and the Identity account (`netlify/functions/account.mts`). The App Store requires this.
- **Report a problem.** After each conversation, people can report it: harmful or offensive, wrong or misleading, didn't work, or something else, with an optional note of up to 500 characters (`netlify/functions/report.mts`).
  - The report is stored on that session's record, next to its saved text if the person kept it, and expires with it after 14 days.
  - Each report also writes one line to the function log: the reason and the random session ID, never the note.
- **Settings:** iPhone only, portrait, dark appearance, iOS 16.4 or later. Older WebKit can't parse the pinned voice widget's regular expressions, so no call can start there; the web build targets the same WebKit (`vite.config.ts`). Uploads must be built with Xcode 26 and the iOS 26 SDK, which CI uses. The bundle ID is `com.tsuko.app`; change it to your own (`capacitor.config.ts` and the Xcode project) before your first upload. The CI run number is the build number.
- **Fallback.** `TSUKO_IOS_SHELL=live` (or the workflow's "shell: live" option) builds the earlier shell, which opens the live site and signs in with cookies as Safari does. Use it only to compare behaviour on a device; App Review expects the bundled app.
- **Files:**
  - `capacitor.config.ts`
  - `ios/` (Xcode project; Swift Package Manager, no CocoaPods)
  - `scripts/ios-sync.mjs` copies the build into the project and leaves out the film's WebM, since WebKit plays the MP4. For the fallback it writes the shell's two pages into the ignored `app-shell/`, from the website's offline page.
  - `scripts/ios-assets.mjs` regenerates the icon and launch image from `public/icon.svg`.
  - `.github/workflows/ios.yml`


## Building

- **Your site's address.** Set `VITE_SITE_ORIGIN` to your deployed site (for example `https://your-site.netlify.app`) before `npm run build`. `npm run ios:sync` refuses to run without it. In CI, set the repository variable `TSUKO_SITE_URL`.
- **On a Mac:** `npm ci`, then `npm run build`, `npm run ios:sync` and `npm run ios:open`, and build in Xcode.
- **New icon artwork:** `npm run ios:assets`.
- **In CI:** `.github/workflows/ios.yml` builds the web app, builds the iOS app unsigned for the simulator, archives an unsigned Release build, and launches it on a simulator, keeping a screenshot and console log as the `ios-smoke` artifact.

## Publishing to TestFlight

You need an Apple Developer Program membership, an app record in App Store Connect with your own bundle ID, and an App Store Connect API key (Team key, Admin role, for cloud-managed signing). Add these repository secrets in GitHub (Settings → Secrets and variables → Actions):

- `APPLE_TEAM_ID`: your Team ID
- `ASC_KEY_ID` and `ASC_ISSUER_ID`: from the API key
- `ASC_KEY_P8`: the full text of the `.p8` file

Then run the workflow by hand (Actions → iOS → Run workflow → tick "Archive, sign and upload").

For the App Store itself, check Apple's current review guidelines. Points that matter for an app like this: account deletion inside the app (built in), a way to report AI content (built in, read reports under Your access → Reports with the `admin` role), a privacy policy and support page (`/privacy/` and `/support/`, which need `TSUKO_PUBLISHER` and `TSUKO_SUPPORT_EMAIL`), and a working review account (give it the `reviewer` role).
