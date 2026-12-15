// Renders the iOS app icon and launch image from public/icon.svg into the Xcode
// asset catalog. App Store icons must be opaque squares (iOS rounds the corners),
// so the artwork is drawn on its own background colour.
// Usage: node scripts/ios-assets.mjs
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';

const svg = readFileSync('public/icon.svg', 'utf8');
const assets = 'ios/App/App/Assets.xcassets';
const browser = await chromium.launch();
async function render(path, size, background, artwork, scale) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<html><body style="margin:0;background:${background};display:grid;place-items:center;width:${size}px;height:${size}px">
    <div style="width:${size * scale}px;height:${size * scale}px">${artwork.replace('<svg ', '<svg width="100%" height="100%" ')}</div></body></html>`);
  await page.screenshot({ path, omitBackground: false });
  await page.close();
}
// The icon: the full artwork, edge to edge.
await render(`${assets}/AppIcon.appiconset/AppIcon-512@2x.png`, 1024, '#0593c6', svg, 1);
// The launch image: only the sphere, small, on the app's own background, as the web app opens on it.
const sphere = svg
  .replace(/<rect[^>]*\/>/g, '')
  .replace('viewBox="0 0 512 512"', 'viewBox="64 64 384 384"');
for (const name of ['splash-2732x2732.png', 'splash-2732x2732-1.png', 'splash-2732x2732-2.png']) {
  await render(`${assets}/Splash.imageset/${name}`, 2732, '#0593c6', sphere, 0.15);
}
await browser.close();
console.log('iOS icon and launch images written');
