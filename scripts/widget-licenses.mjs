// Writes public/vendor/ElevenLabs-THIRD-PARTY.txt: the licences of the libraries bundled inside the
// pinned ElevenLabs widget (scripts/build-widget.mjs). They reach no node_modules of ours, so this reads
// them from npm. Run it again whenever the widget changes, with the lockfile of that widget's release:
//   curl -o /tmp/pnpm-lock.yaml https://raw.githubusercontent.com/elevenlabs/packages/refs/tags/@elevenlabs/convai-widget-embed@0.18.3/pnpm-lock.yaml
//   node scripts/widget-licenses.mjs /tmp/pnpm-lock.yaml
// It follows the widget's production dependencies through that lockfile, so every version is the one
// the release was built with, and takes each licence from the package's own npm tarball.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const WIDGET = JSON.parse(
  readFileSync('node_modules/@elevenlabs/convai-widget-embed/package.json', 'utf8'),
).version;
// Code the widget carries without a dependency: its raw-audio worklet says its mu-law encoding was
// "taken from the wavefile library" (lib/codecs/mulaw.js, which is alawmulaw's codec).
const EXTRA = {
  'wavefile@11.0.0': `The mu-law code in raw-audio-processor-${WIDGET}.worklet.js, which credits this library's lib/codecs/mulaw.js. The version it came from isn't stated; this is the licence of 11.0.0.`,
};

const lockfile = process.argv[2];
if (!lockfile) throw new Error('Usage: node scripts/widget-licenses.mjs <pnpm-lock.yaml>');
const lines = readFileSync(lockfile, 'utf8').split('\n');
const unquote = text =>
  text
    .trim()
    .replace(/:( \{\})?$/, '')
    .replace(/^'(.*)'$/, '$1');
/** A top-level section of pnpm's lockfile 9 as a map: each entry's dependencies, name to version. */
function dependencies(title) {
  const start = lines.indexOf(`${title}:`);
  const end = lines.findIndex((line, i) => i > start && /^\S/.test(line));
  const result = new Map();
  let entry, block, name;
  for (const line of lines.slice(start + 1, end < 0 ? undefined : end)) {
    const indent = line.search(/\S/);
    if (indent === 2) result.set((entry = unquote(line)), new Map());
    else if (indent === 4) block = line.trim();
    else if (block !== 'dependencies:') continue;
    // Importers spell a dependency over three lines (name, specifier, version); snapshots on one.
    else if (title === 'importers' && indent === 6) name = unquote(line);
    else if (title === 'importers' && line.trim().startsWith('version: '))
      result.get(entry).set(name, line.trim().slice('version: '.length));
    else if (title === 'snapshots' && indent === 6) {
      const at = line.indexOf(': ');
      result.get(entry).set(unquote(line.slice(0, at)), line.slice(at + 2).trim());
    }
  }
  return result;
}
const importers = dependencies('importers');
const snapshots = dependencies('snapshots');

const seen = new Set();
const specs = new Set(Object.keys(EXTRA));
function visit(name, version) {
  // Workspace packages, such as @elevenlabs/client, are ElevenLabs' own (ElevenLabs-LICENSE.txt).
  if (version.startsWith('link:')) {
    for (const [dep, spec] of importers.get(`packages/${version.slice('link:../'.length)}`))
      visit(dep, spec);
    return;
  }
  const key = `${name}@${version}`;
  if (seen.has(key) || name.startsWith('@types/')) return;
  seen.add(key);
  specs.add(`${name}@${version.replace(/\(.*$/, '')}`);
  for (const [dep, spec] of snapshots.get(key) ?? []) visit(dep, spec);
}
for (const [name, version] of importers.get('packages/convai-widget-core')) visit(name, version);

const work = mkdtempSync(join(tmpdir(), 'widget-licenses-'));
try {
  execFileSync('npm', ['pack', '--silent', '--pack-destination', work, ...specs], {
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  const entries = [];
  for (const tarball of readdirSync(work).filter(file => file.endsWith('.tgz'))) {
    const path = join(work, tarball);
    const files = execFileSync('tar', ['-tzf', path], { encoding: 'utf8' }).split('\n');
    const root = files[0].split('/')[0];
    const notices = files.filter(
      file =>
        /^[^/]+\/(licen[cs]e|copying|notice)([-.][\w.-]*)?$/i.test(file) &&
        !/\.[cm]?[jt]s$/.test(file),
    );
    const out = mkdtempSync(join(work, 'package-'));
    execFileSync('tar', ['-xzf', path, '-C', out, `${root}/package.json`, ...notices]);
    const pkg = JSON.parse(readFileSync(join(out, root, 'package.json'), 'utf8'));
    let texts = notices.map(file => readFileSync(join(out, file), 'utf8'));
    let note = EXTRA[`${pkg.name}@${pkg.version}`];
    if (!texts.length) {
      // No licence file: the notices its source files open with. A header that only goes on from
      // another one (generated files add their own lines) is that notice again.
      const sources = files.filter(file => /\.[cm]?js$/.test(file));
      execFileSync('tar', ['-xzf', path, '-C', out, ...sources]);
      const headers = new Set(
        sources
          .map(file => /^(?:\/\/.*\n)+/.exec(readFileSync(join(out, file), 'utf8'))?.[0] ?? '')
          .map(header => header.replace(/^\/\/ ?/gm, ''))
          .filter(header => /copyright/i.test(header)),
      );
      texts = [...headers].filter(h => ![...headers].some(o => o !== h && h.startsWith(o)));
      note = 'The package has no licence file; these are the notices in its source files.';
    }
    if (!texts.length) throw new Error(`${pkg.name}@${pkg.version} has no licence text.`);
    entries.push({ ...pkg, note, texts: texts.map(text => text.replace(/\r\n?/g, '\n').trim()) });
  }
  entries.sort((a, b) => a.name.replace(/^@/, '').localeCompare(b.name.replace(/^@/, '')));
  const text = [
    `Libraries bundled in the ElevenLabs widget ${WIDGET} (/vendor/elevenlabs-widget-${WIDGET}-tsuko.js)`,
    '',
    'The widget is MIT-licensed by ElevenLabs (ElevenLabs-LICENSE.txt). These are the libraries it bundles,',
    `at the versions its ${WIDGET} release pinned (pnpm-lock.yaml in github.com/elevenlabs/packages, tag`,
    `@elevenlabs/convai-widget-embed@${WIDGET}), each with the licence from its npm package. The bundle may`,
    'leave out parts of some. Written by scripts/widget-licenses.mjs.',
    ...entries.flatMap(entry => [
      '',
      '='.repeat(78),
      `${entry.name} ${entry.version}`,
      `Licence: ${typeof entry.license === 'string' ? entry.license : 'see below'}`,
      ...(entry.note ? [entry.note] : []),
      ...entry.texts.flatMap(text => ['', text]),
    ]),
    '',
  ].join('\n');
  writeFileSync('public/vendor/ElevenLabs-THIRD-PARTY.txt', text);
  console.log(`widget-licenses: wrote the licences of ${entries.length} packages`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
