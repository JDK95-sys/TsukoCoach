import { defineConfig, loadEnv, type Plugin } from 'vite';
import netlify from '@netlify/vite-plugin';
import { notices } from './scripts/build-notices.ts';

// The home page's headline is set in Hanken Grotesk, which the stylesheet asks for only once the
// script has run. The page asks for its Latin face at once instead, beside the script, so the
// headline paints in it rather than in a fallback that swaps.
const preloadFont = (): Plugin => ({
  name: 'tsuko-preload-font',
  transformIndexHtml: {
    order: 'post',
    handler(html, { bundle }) {
      const font = Object.keys(bundle ?? {}).find(name =>
        /hanken-grotesk-latin-wght-normal-[\w-]+\.woff2$/.test(name),
      );
      return font
        ? [
            {
              tag: 'link',
              attrs: {
                rel: 'preload',
                href: `/${font}`,
                as: 'font',
                type: 'font/woff2',
                crossorigin: '',
              },
              injectTo: 'head',
            },
          ]
        : html;
    },
  },
});

export default defineConfig(({ mode }) => {
  // `npm run dev` runs the Netlify functions locally through the plugin. They read their settings
  // from process.env, so a local .env (see .env.example) is loaded there. Nothing in it reaches the
  // browser bundle: client code only ever sees VITE_ variables, and Tsuko's only one is the public VITE_SITE_ORIGIN.
  Object.assign(process.env, { ...loadEnv(mode, process.cwd(), ''), ...process.env });
  return {
    plugins: [netlify(), notices(), preloadFont()],
    // The iOS app's floor, iOS 16.4 (ios/App/App.xcodeproj), is the first WebKit that parses the
    // pinned voice widget's regular expressions. Vite 8's default targets, named here so that an
    // upgrade can't raise the floor unnoticed.
    build: {
      target: ['safari16.4', 'ios16.4', 'chrome111', 'edge111', 'firefox114'],
      // Fonts are never inlined as data: URLs, which the policy's font-src 'self' would refuse.
      assetsInlineLimit: (file: string) => (file.endsWith('.woff2') ? false : undefined),
    },
  };
});
