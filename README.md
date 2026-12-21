# Creamy Bites — Love at first bite. Play at first click.

A mobile-first gaming portal for the Creamy Bites cafe. Customers open the site on their phone,
pick a nickname (no account), choose a game and play — inside Creamy Bites. Games are uploaded
separately by the owner as ZIP packages; this repository is the platform that hosts, secures,
launches and scores them, plus a small bakery showcase (menu, story, find us).

**No customer login · no rewards, coins or coupons · no ordering or payments.**

## Features

* Mobile-first UI tested at 13 viewports (320 → 1440 px) plus landscape; bottom navigation on phones,
  top navigation on desktop; safe-area and dynamic-viewport aware.
* Guest players: nickname + avatar, persistent in the browser, personal bests, history, data deletion.
* Game library with search, categories, featured game and recently played.
* Full-screen game player: sandboxed iframe in an opaque origin, versioned postMessage protocol,
  loading/error states, rotate prompt, optional fullscreen, pause on tab switch, on-screen D-pad.
* Game-specific daily / weekly / monthly / all-time leaderboards; casual vs server-verified scores.
* Challenges for fun (no prizes).
* Admin (works on a phone): secure login, ZIP upload (opened in the browser) with progress and validation, versioning and
  rollback, signed previews, publish/unpublish, player & score moderation, challenges, analytics,
  bakery menu, brand story/photos, Find Us details, homepage banners, audit log.
* PWA manifest + service worker (app shell only).

## Runs on Cloudflare

One Cloudflare Worker serves the whole domain: the games site and its API, uploaded game files
(sandboxed), photos and the 3D & AR menu at `/menu`. Data and uploaded files live in Cloudflare D1 (no payment card needed).
It fits the Workers Free plan. Games play only on the café Wi-Fi; the menu is open to everyone.
Deploy steps: [docs/cloudflare.md](docs/cloudflare.md).

## Quick start

```bash
npm install
npm run build         # games site + 3D menu → dist/cloudflare
npm run dev:seed      # the Worker on http://localhost:4000 with in-memory test data
npm run dev:client    # optional live-reload UI on http://localhost:5173 · admin: /admin (e2e-admin / e2e-password-12345)
```

`dev:seed` publishes a few copies of a **protocol test harness** (named “Test Game”) so the UI has
something to launch — they are not real games. `npm run dev` keeps data between runs in
`.local-data/` (create the first admin at `/admin` with the bootstrap token from `.dev.vars`).

## Commands

| Command | What it does |
|---|---|
| `npm run dev` / `dev:seed` / `dev:client` | local Worker (saved data / test data) and live-reload UI |
| `npm run build` | builds everything the Worker serves into `dist/cloudflare` |
| `npm run deploy` | builds and deploys to Cloudflare (`wrangler deploy`) |
| `npm test` | Worker API tests + client tests |
| `npm run test:e2e` | Playwright responsive, flow and performance tests |

## Game packages

`game-packages/burger-tower/` is an upload-ready adaptation of *Burger Tower* (three.js and fonts
bundled locally, per-level scores). Build the ZIP with `node game-packages/make-zip.mjs burger-tower`
and upload `game-packages/dist/burger-tower.zip` in **Admin → Games** using the settings in its README.

## Documentation

* [Architecture](docs/architecture.md)
* [Deploying on Cloudflare](docs/cloudflare.md)
* [Mobile design system](docs/mobile-design-system.md)
* [Game upload guide](docs/game-upload-guide.md) — for the owner
* [Game integration guide](docs/game-integration-guide.md) + [SDK](docs/sdk/creamy-bites-sdk.js) — for game developers
* [Security](docs/security.md)

## Brand

The original Creamy Bites cupcake logo (`logo/logo.jpeg`) is used as-is; the web variants in
`client/src/assets/` are resized/cropped copies of that file, never redrawn. Bakery menu, story,
address, hours and contact details are entered by the owner in the admin — nothing is invented.
