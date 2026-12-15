// Writes third-party-notices.txt into the build: the licence of every npm package with code in the
// app's bundle, read from node_modules, then the build tools' helpers in that code, the vendored files
// in public/vendor and the iPhone app's native runtime. The iOS app copies dist/, so it ships the same
// file. The build stops when something it ships has no licence text to give.
import { readFileSync, readdirSync } from 'node:fs';
import type { Plugin } from 'vite';

const LICENCE_FILE = /^(licen[cs]e|copying|notice)([-.][\w.-]*)?$/i;
// The build tools' own helpers have no package path.
const HELPERS = { '\0vite/': 'vite', '\0rolldown/': 'rolldown' };
// What covers each vendored file. scripts/widget-licenses.mjs writes ElevenLabs-THIRD-PARTY.txt.
const VENDORED = [
  {
    files: /^(elevenlabs-widget-.+-tsuko\.js|(raw-audio|audio-concat)-processor-.+\.worklet\.js)$/,
    licences: ['ElevenLabs-LICENSE.txt', 'ElevenLabs-NOTICE.txt', 'ElevenLabs-THIRD-PARTY.txt'],
  },
  { files: /^libsamplerate-.+\.worklet\.js$/, licences: ['libsamplerate-LICENSE.md'] },
];
// For a package that names the MIT License but ships no text of it.
const MIT = `Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

const rule = '='.repeat(78);
const read = (path: string) => readFileSync(path, 'utf8').replace(/\r\n?/g, '\n').trim();

/** A package's name, version, licence and licence text, from its directory in node_modules. */
function packageNotice(dir: string, note?: string) {
  const pkg = JSON.parse(readFileSync(`${dir}/package.json`, 'utf8'));
  const files = readdirSync(dir).filter(f => LICENCE_FILE.test(f) && !/\.[cm]?[jt]s$/.test(f));
  // Vite's licence goes on to the dependencies it bundles itself, which aren't in Tsuko's code.
  let texts = files.map(file =>
    read(`${dir}/${file}`)
      .split(/^# Licenses of bundled/m)[0]
      .trim(),
  );
  if (!texts.length && pkg.license === 'MIT') {
    note = `${note ? `${note} ` : ''}The package ships no licence text; its package.json names the MIT License and ${pkg.author?.name ?? pkg.author} as its author.`;
    texts = [MIT];
  }
  if (!texts.length) throw new Error(`build-notices: ${pkg.name} ships no licence text.`);
  const heading = [rule, `${pkg.name} ${pkg.version}`, `Licence: ${pkg.license}`, note];
  return [heading.filter(Boolean).join('\n'), ...texts].join('\n\n');
}

/** Each vendored file's licences, checking that every file there is covered. */
function vendoredNotices() {
  const files = readdirSync('public/vendor');
  const licences = new Set(VENDORED.flatMap(entry => entry.licences));
  for (const file of files)
    if (!licences.has(file) && !VENDORED.some(entry => entry.files.test(file)))
      throw new Error(`build-notices: no licence covers public/vendor/${file}.`);
  const widget = files
    .map(file => /^elevenlabs-widget-(.+)-tsuko\.js$/.exec(file)?.[1])
    .find(Boolean);
  if (!read('public/vendor/ElevenLabs-THIRD-PARTY.txt').split('\n')[0].includes(` ${widget} `))
    throw new Error(`build-notices: run scripts/widget-licenses.mjs for widget ${widget}.`);
  return VENDORED.map(entry => {
    const covered = files.filter(file => entry.files.test(file)).map(file => `/vendor/${file}`);
    const texts = entry.licences.map(file => read(`public/vendor/${file}`));
    return [[rule, ...covered].join('\n'), ...texts].join('\n\n');
  });
}

export function notices(): Plugin {
  return {
    name: 'tsuko-third-party-notices',
    apply: 'build',
    generateBundle(_, bundle) {
      const packages = new Set<string>();
      const helpers = new Set<string>();
      const addPackage = (id: string) => {
        const at = id.lastIndexOf('/node_modules/');
        if (at < 0) return;
        const start = at + '/node_modules/'.length;
        const [scope, name] = id.slice(start).split('/');
        packages.add(id.slice(0, start) + (scope.startsWith('@') ? `${scope}/${name}` : scope));
      };
      for (const chunk of Object.values(bundle))
        if (chunk.type === 'chunk')
          for (const [id, module] of Object.entries(chunk.modules)) {
            if (!module.renderedLength) continue;
            addPackage(id);
            for (const [prefix, tool] of Object.entries(HELPERS))
              if (id.startsWith(prefix)) helpers.add(`node_modules/${tool}`);
          }
      // A package's stylesheet ships too, with the files it points to (a font and its faces),
      // though it leaves no code in a chunk.
      for (const id of this.getModuleIds()) if (/\.css$/.test(id)) addPackage(id);
      const byName = (a: string, b: string) =>
        a.split('/node_modules/').at(-1)!.localeCompare(b.split('/node_modules/').at(-1)!);
      const banner = '#'.repeat(78);
      const part = (title: string, entries: string[]) =>
        [`${banner}\n# ${title}\n${banner}`, ...entries].join('\n\n');
      const text = [
        "Third-party notices for Tsuko\n\nTsuko's website and iPhone app are built with the open-source software below.\nEach entry names it, its version and licence, and gives the licence text it comes with.",
        part(
          "Packages in the app's code",
          [...packages].sort(byName).map(dir => packageNotice(dir)),
        ),
        part(
          'Helpers the build tools add to that code',
          [...helpers].sort().map(dir => packageNotice(dir)),
        ),
        part(
          'Files served from /vendor: the voice widget and an audio resampler',
          vendoredNotices(),
        ),
        part("The iPhone app's native runtime", [
          packageNotice(
            'node_modules/@capacitor/ios',
            'The app links Capacitor and its Cordova layer at this version (capacitor-swift-pm,\nbuilt from this package). The Cordova layer includes Apache Cordova code under the\nApache License, Version 2.0, whose text is given above under livekit-client.',
          ),
        ]),
      ].join('\n\n\n');
      if (!text.includes('TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION'))
        throw new Error(
          'build-notices: the Apache License text the Cordova note points to is gone.',
        );
      // The byte-order mark makes browsers read the names in it as UTF-8, whatever the server says.
      const source = `\uFEFF${text}\n`;
      this.emitFile({ type: 'asset', fileName: 'third-party-notices.txt', source });
    },
  };
}
