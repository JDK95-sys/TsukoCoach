// Writes the public privacy policy, terms of use, help and pricing pages into dist/ (served at
// /privacy/, /terms/, /support/ and /pricing/). App Store Connect needs the privacy and support URLs. Who publishes Tsuko and
// how to reach them come from the build environment, so they can be set in Netlify without a code change:
//   TSUKO_PUBLISHER      the person or company that publishes Tsuko
//   TSUKO_SUPPORT_EMAIL  the address people write to
// Without them the pages name no publisher and point people to whoever invited them.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { HISTORY_DAYS } from '../src/history-types.ts';
import { CALL_MINUTES, spell } from '../src/limits.ts';
import { PLANS } from '../src/plans.ts';

const escape = text =>
  text.replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const publisher = process.env.TSUKO_PUBLISHER?.trim();
const email = process.env.TSUKO_SUPPORT_EMAIL?.trim();
if (email && !/^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(email))
  throw new Error('TSUKO_SUPPORT_EMAIL is not an email address.');
if (!publisher || !email)
  console.warn(
    'build-pages: TSUKO_PUBLISHER or TSUKO_SUPPORT_EMAIL is not set. Set both before submitting to the App Store.',
  );
const fields = {
  style: readFileSync('pages/page.css', 'utf8').trim(),
  operator: publisher ? ` Tsuko is published by ${escape(publisher)}.` : '',
  // Mid-sentence only: the controller in the privacy policy, "we" in the terms.
  publisher: publisher ? escape(publisher) : 'the person or company that publishes Tsuko',
  contact: email
    ? `<a href="mailto:${escape(email)}">${escape(email)}</a>`
    : 'the person who invited you to Tsuko',
  // The limits the app states, from the same source.
  days: String(HISTORY_DAYS),
  minutes: spell(CALL_MINUTES),
  // The plans the app sells, from the same source as the server's allowance.
  freeCalls: String(PLANS.free.callsPerMonth),
  paidCalls: String(PLANS.tsuko.callsPerMonth),
  monthly: String(PLANS.tsuko.monthly),
  yearly: String(PLANS.tsuko.yearly),
};
const pages = ['privacy', 'terms', 'support', 'pricing'];
for (const page of pages) {
  const html = readFileSync(`pages/${page}.html`, 'utf8').replace(/\{\{(\w+)\}\}/g, (_, name) => {
    if (!(name in fields)) throw new Error(`pages/${page}.html has an unknown field: ${name}`);
    return fields[name];
  });
  mkdirSync(`dist/${page}`, { recursive: true });
  writeFileSync(`dist/${page}/index.html`, html);
}
console.log(`build-pages: wrote ${pages.map(page => `dist/${page}/`).join(', ')}`);
