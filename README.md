# Hustle & Hash

**Hustle & Hash** is an original table-service diner management game. Play as Pip, a speedy waitress with twin buns: seat guests, take orders, hand tickets to Chef Bram, carry hot plates straight to the tables, bus and reset booths, build action chains and color-match combos, upgrade your diner, and survive three themed venues (Hustle & Hash Diner, Lagoon Luau Lounge, Moonbase Malt Shop) plus an endless mode. Watch out for Baron Von Crumb, the grand finale boss.

Everything (art, audio, characters) is procedural and original. It is drawn with Canvas2D, and the sound is synthesized with Web Audio.

Built with Vite, React, TypeScript and Canvas2D.

## Run

```bash
npm install
npm run dev       # dev server
npm run verify    # typecheck + unit tests + production build
npm run preview   # serve the production build (port 4173)
```

Requires Node >= 22.12.

## Tests

```bash
npm run test:unit                              # Vitest
PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright npx playwright test --grep @tier1   # tiers @tier1 .. @tier5
```

## Build & deploy

`npm run build` writes a static site to `dist/`. Because the build uses relative asset paths, the site can be hosted from the root of a domain or from a sub-path.

**Vercel:** import the repo. `vercel.json` already sets the Vite framework, the `npm run build` command and the `dist` output directory. No environment variables are needed.

## Installable PWA (offline)

Hustle & Hash is an installable Progressive Web App:

- `public/manifest.webmanifest` (standalone, landscape, root `/` scope) plus 192/512/maskable PNG icons in `public/icons/` (regenerate with `PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright node scripts/gen-icons.mjs`).
- `src/pwa/sw.template.js` is turned into `dist/sw.js` by a small Vite plugin at build time. It precaches the app shell and the hashed JS/CSS (cache version = build hash), serves assets cache-first and navigations network-first with an offline `index.html` fallback, and cleans old caches on activate. It never intercepts `/api/*` routes or cross-origin requests, so serverless functions and OAuth sign-in keep working.
- On first launch (when not already running installed) an in-theme install screen offers the native install prompt, or Share → "Add to Home Screen" steps on iOS / browser-menu steps elsewhere. "Play in browser for now" skips it for the session. A small Install button also appears on the title screen when the browser offers installation.
- Automation bypass: the install gate and service worker registration are skipped when `navigator.webdriver` is true or the URL has `?nopwa`; `?forcepwa` forces both on (used by the `@tier6` Playwright tests).

## Saves

Progress (coins, stars, upgrades, hats, settings) is stored in the browser's `localStorage` on each device. There is no server or account, so saves do not sync between devices or browsers.
