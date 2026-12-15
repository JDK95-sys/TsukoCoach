// Copies the built web app and the plugin list into the iOS project (npx cap sync ios), then
// drops the film's WebM copy: WebKit plays the MP4, so the WebM would only add 25 MB to the app.
// Run `npm run build` first. TSUKO_IOS_SHELL=live syncs the live-site shell instead (see
// capacitor.config.ts), whose two pages this script writes from the website's offline page.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import config from '../capacitor.config.ts';

// The app talks to a deployed copy of the site, so it needs that address: VITE_SITE_ORIGIN baked into
// the build for the bundled app, TSUKO_SITE_URL for the live-site shell.
if (
  process.env.TSUKO_IOS_SHELL === 'live'
    ? !process.env.TSUKO_SITE_URL
    : !process.env.VITE_SITE_ORIGIN
)
  throw new Error(
    'Set TSUKO_SITE_URL (live shell) or VITE_SITE_ORIGIN (bundled app, set before `npm run build`) to your deployed site.',
  );

if (config.server?.url) {
  // Both of the shell's pages, the start page and the one shown when the site can't load, are the
  // website's offline page with "Try again" pointing at the live site.
  const offline = readFileSync('public/offline.html', 'utf8');
  if (!offline.includes('href="/"'))
    throw new Error('public/offline.html has no "Try again" link.');
  const page = offline.replace('href="/"', `href="${config.server.url}/"`);
  mkdirSync(config.webDir, { recursive: true });
  for (const name of ['index.html', 'offline.html'])
    writeFileSync(`${config.webDir}/${name}`, page);
}
execFileSync('npx', ['cap', 'sync', 'ios'], { stdio: 'inherit' });
const media = 'ios/App/App/public/media';
let dropped = 0;
try {
  for (const file of readdirSync(media))
    if (file.endsWith('.webm')) {
      rmSync(`${media}/${file}`);
      dropped++;
    }
} catch {
  /* The live-site shell has no media folder. */
}
console.log(`iOS web assets synced${dropped ? `; ${dropped} WebM file(s) left out` : ''}`);
