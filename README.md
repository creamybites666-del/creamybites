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
* Game library from MongoDB with search, categories, featured game and recently played.
* Full-screen game player: sandboxed iframe on an isolated origin, versioned postMessage protocol,
  loading/error states, rotate prompt, optional fullscreen, pause on tab switch, on-screen D-pad.
* Game-specific daily / weekly / monthly / all-time leaderboards; casual vs server-verified scores.
* Challenges for fun (no prizes).
* Admin (works on a phone): secure login, ZIP upload with progress and validation, versioning and
  rollback, signed previews, publish/unpublish, player & score moderation, challenges, analytics,
  bakery menu, brand story/photos, Find Us details, homepage banners, audit log.
* PWA manifest + service worker (app shell only).

## Cloudflare (games + 3D menu on one domain)

One Cloudflare Worker serves `/menu` (the 3D & AR menu, from `menu-3d/`) and passes everything
else, including `/games`, through to the Render game server. Render stays live. Games still play
only on the café Wi-Fi, and the menu is open to everyone. Setup: [docs/cloudflare.md](docs/cloudflare.md).

## Quick start (no MongoDB needed)

```bash
npm install
npm run dev:seed      # API :4000 + isolated game host :4001, in-memory MongoDB with test data
npm run dev:client    # http://localhost:5173  ·  admin: /admin  (e2e-admin / e2e-password-12345)
```

`dev:seed` publishes a few copies of a **protocol test harness** (named “Test Game”) so the UI has
something to launch — they are not real games. Use `npm run dev:memory` for an empty database
(create the first admin at `/admin` with the bootstrap token printed in `server/src/dev/memoryServer.ts`).

## Commands

| Command | What it does |
|---|---|
| `npm run dev:server` / `dev:client` | development servers (real MongoDB via `server/.env`) |
| `npm run build` / `npm start` | production build / start |
| `npm test` | server + client unit/integration tests |
| `npm run test:e2e` | Playwright responsive, flow and performance tests |
| `npm run admin:create -- <user>` | create or reset an admin |

## Game packages

`game-packages/burger-tower/` is an upload-ready adaptation of *Burger Tower* (three.js and fonts
bundled locally, per-level scores). Build the ZIP with `node game-packages/make-zip.mjs burger-tower`
and upload `game-packages/dist/burger-tower.zip` in **Admin → Games** using the settings in its README.

## Documentation

* [Architecture](docs/architecture.md)
* [Cloudflare: games + 3D menu on one domain](docs/cloudflare.md)
* [Mobile design system](docs/mobile-design-system.md)
* [Game upload guide](docs/game-upload-guide.md) — for the owner
* [Game integration guide](docs/game-integration-guide.md) + [SDK](docs/sdk/creamy-bites-sdk.js) — for game developers
* [Security](docs/security.md)
* [Deployment](docs/deployment.md)

## Brand

The original Creamy Bites cupcake logo (`logo/logo.jpeg`) is used as-is; the web variants in
`client/src/assets/` are resized/cropped copies of that file, never redrawn. Bakery menu, story,
address, hours and contact details are entered by the owner in the admin — nothing is invented.
