import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

// Pinned upstream MIT widget. Keep the UI/SDK intact; bridge callbacks that
// upstream otherwise overwrites, pass on why a call failed to start, serve its
// audio worklets from this site, and remove its external Google Fonts import.
const source = 'node_modules/@elevenlabs/convai-widget-embed';
let bundle = await readFile(`${source}/dist/index.js`, 'utf8');
const hash = createHash('sha256').update(bundle).digest('hex');
if (hash !== '428f4ee85bcfa5159f08f276b283b868008a4b14e8eb31690b73e6ef3486fb50')
  throw new Error('Unreviewed widget bundle; stop and review the upstream change.');
const needle = 't.current=Sv.startSession({...g,';
if (bundle.split(needle).length !== 2)
  throw new Error('Widget source changed; review the adapter before building.');
bundle = bundle.replace(needle, 't.current=tsukoWidgetStart(Sv,g,{...g,');
const font = '@import "https://fonts.googleapis.com/css2?family=Inter:wght@400,500&display=swap";';
if (bundle.split(font).length !== 2) throw new Error('Widget font source changed.');
bundle = bundle.replace(font, '');
// A browser that can't play audio at the agent's sample rate, as Safari often can't, makes the
// widget resample its speaker output. That step doesn't get the resampler path the app passes,
// so it fetched upstream's CDN copy, which the CSP refuses ("Not allowed by CSP" in Safari).
// The same file, version 2.1.2, is served from this site.
const resampler =
  '`https://cdn.jsdelivr.net/npm/@alexanderolsen/libsamplerate-js@2.1.2/dist/libsamplerate.worklet.js`';
if (bundle.split(resampler).length !== 2) throw new Error('Widget resampler source changed.');
bundle = bundle.replace(resampler, '`/vendor/libsamplerate-2.1.2.worklet.js`');
const helper = `function tsukoWidgetStart(sdk, external, options) {
  for (const key of ['onMessage', 'onModeChange', 'onStatusChange', 'onDisconnect']) {
    const own = options[key], listener = external[key];
    if (listener && own !== listener) options[key] = (...args) => {
      try { own?.(...args); } finally { listener(...args); }
    };
  }
  return sdk.startSession(options).catch(error => {
    external.onError?.('widget_connection_failed', {
      reason: error instanceof Error ? error.message : String(error),
    });
    throw error;
  });
}\n`;
bundle = bundle.replace('(function(){', `(function(){${helper}`);
await mkdir('public/vendor', { recursive: true });
// The SDK builds its two audio worklets from blob: or data: URLs unless it's given paths, and
// upstream advises serving them as files on a site with a strict CSP. Same code, same version.
for (const [name, file] of [
  ['rawAudioProcessor', 'raw-audio-processor'],
  ['audioConcatProcessor', 'audio-concat-processor'],
]) {
  const parts = bundle.split(`(\`${name}\`,\``);
  const code = parts[1]?.slice(0, parts[1].indexOf('`'));
  if (parts.length !== 2 || /\\|\$\{/.test(code) || !code.includes(`registerProcessor("${name}"`))
    throw new Error(`Worklet ${name} changed; review it before building.`);
  await writeFile(`public/vendor/${file}-0.18.3.worklet.js`, code);
}
await writeFile('public/vendor/elevenlabs-widget-0.18.3-tsuko.js', bundle);
await copyFile(`${source}/LICENSE`, 'public/vendor/ElevenLabs-LICENSE.txt');
await copyFile(
  'node_modules/@alexanderolsen/libsamplerate-js/dist/libsamplerate.worklet.js',
  'public/vendor/libsamplerate-2.1.2.worklet.js',
);
await copyFile(
  'node_modules/@alexanderolsen/libsamplerate-js/LICENSE.md',
  'public/vendor/libsamplerate-LICENSE.md',
);
await writeFile(
  'public/vendor/ElevenLabs-NOTICE.txt',
  `ElevenLabs convai-widget-embed 0.18.3 (MIT)\nUpstream: https://github.com/elevenlabs/packages\nUpstream bundle SHA-256: ${hash}\nTsuko changes: callback forwarding; the reason a call failed to start passed on; the audio worklets and the resampler served from this site; no Google Fonts import.\nRebuild: node scripts/build-widget.mjs\n`,
);
