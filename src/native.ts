// Native touches for the iOS app, which runs this web app inside Capacitor. In a browser
// `native` is false and every function here returns at once; the plugin code is split out and
// only fetched inside the app.
import { Capacitor, registerPlugin } from '@capacitor/core';

export const native = Capacitor.isNativePlatform();
/** The App Store build carries the web app inside it and runs on capacitor://localhost; the
 *  development shell opens the live site instead. Only the bundled app needs the site's address. */
export const bundled = native && location.protocol === 'capacitor:';
// Set VITE_SITE_ORIGIN at build time to the deployed site the iOS app talks to (it isn't secret).
export const siteOrigin = (import.meta.env?.VITE_SITE_ORIGIN ?? '').replace(/\/$/, '');

/** Light status bar text over the dark page, then fade out the launch screen. */
export async function startNative() {
  if (!native) return;
  const [{ StatusBar, Style }, { SplashScreen }] = await Promise.all([
    import('@capacitor/status-bar'),
    import('@capacitor/splash-screen'),
  ]);
  await StatusBar.setStyle({ style: Style.Dark }).catch(() => undefined);
  await SplashScreen.hide({ fadeOutDuration: 250 }).catch(() => undefined);
  // A page that reloaded mid-call never gave the loudspeaker back; a fresh page lets go of it.
  void preferSpeaker(false);
}

/** People talk without touching the screen, so it must not lock mid-call; locking would end the call. */
export async function keepScreenAwake(awake: boolean) {
  if (!native) return;
  const { KeepAwake } = await import('@capacitor-community/keep-awake');
  await (awake ? KeepAwake.keepAwake() : KeepAwake.allowSleep()).catch(() => undefined);
}

/** A small physical cue when a call connects or ends. */
export async function tap(weight: 'light' | 'medium' = 'light') {
  if (!native) return;
  const { Haptics, ImpactStyle } = await import('@capacitor/haptics');
  await Haptics.impact({
    style: weight === 'medium' ? ImpactStyle.Medium : ImpactStyle.Light,
  }).catch(() => undefined);
}

type AudioRoutePlugin = {
  preferSpeaker(): Promise<{ outputs: string[] }>;
  releaseSpeaker(): Promise<void>;
};
/** The app's own plugin, ios/App/App/AudioRoute.swift. A build without it rejects every call. */
const AudioRoute = registerPlugin<AudioRoutePlugin>('AudioRoute');

/**
 * Tsuko's voice belongs on the loudspeaker, not the earpiece. The app asks iOS for that while a
 * call runs and lets go afterwards; a browser can't choose, and a build without the plugin keeps
 * whatever route iOS picks. Neither ever fails the call.
 */
export async function preferSpeaker(on: boolean) {
  if (!native) return;
  if (!on) {
    await AudioRoute.releaseSpeaker().catch(() => undefined);
    return;
  }
  const result = await AudioRoute.preferSpeaker().catch(() => undefined);
  // The route, for the device check in docs/IOS.md; Capacitor writes the page's console to the app's output.
  if (result) console.info(`Tsuko audio outputs: ${result.outputs.join(', ')}`);
}

/** A download has nowhere to go inside the app, so text goes to the share sheet (Files, Notes, Mail). */
async function shareText(text: string, title: string) {
  const { Share } = await import('@capacitor/share');
  await Share.share({ title, text, dialogTitle: title }).catch(() => undefined);
}

/** Saves text as a file: a download in the browser, the share sheet in the app. */
export function downloadText(text: string, filename: string) {
  if (native) {
    void shareText(text, filename.replace(/\.\w+$/, '').replace(/-/g, ' '));
    return;
  }
  const type = filename.endsWith('.json') ? 'application/json' : 'text/plain;charset=utf-8';
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** The privacy policy and help pages live on the website; in the iOS app these links open Safari. */
export const sitePage = (path: string) => `${bundled ? siteOrigin : ''}${path}`;
