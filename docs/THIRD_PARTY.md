# Third-party files

Files from outside Tsuko that ship in the app, with their licences. npm packages whose code or
stylesheets reach the bundle are also listed, with their licence texts, in `third-party-notices.txt`,
which the build writes (`scripts/build-notices.ts`); vendored files under `public/vendor` are covered
there too.

Nothing is loaded from another host at runtime: the Content-Security-Policy allows only this site for
scripts, styles, fonts and images (`netlify.toml`).

## Fonts

- **Hanken Grotesk** (variable, weights 100 to 900), the home page's typeface.
  - Package: `@fontsource-variable/hanken-grotesk` 5.3.0 (npm), imported in `src/main.tsx`. Vite copies
    its `woff2` files into `/assets`; browsers fetch only the subsets a page uses (Latin, 35 KB).
  - Licence: SIL Open Font License 1.1. Copyright 2021 The Hanken Grotesk Project Authors
    (https://github.com/marcologous/hanken-grotesk). The licence text ships in the package (`LICENSE`)
    and in `third-party-notices.txt`.
  - Why: chosen against Onest, Host Grotesk and Geist for the home page's thin display type.

## Code

No third-party code is vendored for the home page or its ambient light. The flow the motes ride
(`src/AmbientLight.tsx`) is written for Tsuko: the curl of a stream function made of a few sine
waves, after Bridson, Houriham and Nordenstam, "Curl-noise for procedural fluid flow" (SIGGRAPH 2007),
without the noise. The dither is interleaved gradient noise (Jimenez, "Next Generation Post
Processing in Call of Duty: Advanced Warfare", SIGGRAPH 2014), a published formula, as main used.
The motes' seeded random source is the mulberry32 generator (Tommy Ettinger), a few lines placed in
the public domain by its author.
