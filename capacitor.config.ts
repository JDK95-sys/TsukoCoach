import type { CapacitorConfig } from '@capacitor/cli';

// The iOS app carries the built web app (dist/) and runs it on capacitor://localhost. It signs
// in against the site's Identity endpoint and calls the site's API with a bearer token
// (src/auth.ts, netlify/functions/_shared/app-origin.ts). Native plugins add what a browser tab
// can't: the microphone prompt, keeping the screen awake during a call, haptics, the share
// sheet, the status bar and splash.
//
// TSUKO_IOS_SHELL=live builds the earlier shell instead: it opens the live site, which then
// signs in with cookies exactly as Safari does. It suits a quick TestFlight check, but App
// Review expects apps to be self-contained. scripts/ios-sync.mjs writes its pages into app-shell/.
// See docs/IOS.md.
const live = process.env.TSUKO_IOS_SHELL === 'live';

const config: CapacitorConfig = {
  appId: 'com.tsuko.app',
  appName: 'Tsuko',
  webDir: live ? 'app-shell' : 'dist',
  ...(live ? { server: { url: process.env.TSUKO_SITE_URL ?? '', errorPath: 'offline.html' } } : {}),
  ios: {
    backgroundColor: '#0593c6',
    contentInset: 'never',
    preferredContentMode: 'mobile',
  },
  plugins: {
    // The web app hides the launch screen as soon as it starts; the timeout covers the offline page.
    SplashScreen: {
      launchAutoHide: true,
      launchShowDuration: 3000,
      launchFadeOutDuration: 250,
      backgroundColor: '#0593c6',
      showSpinner: false,
    },
    StatusBar: { style: 'DARK', overlaysWebView: true },
  },
};

export default config;
