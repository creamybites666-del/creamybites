# Deployment

One Node process serves the API, the built client, uploaded media **and** (by Host header) the
isolated game origin. You need two hostnames pointing at it, e.g. `creamybites.example` and
`games.creamybites.example`, both with HTTPS.

## Render (single web service) — quickest setup

1. Create a **Web Service** from the GitHub repo. Build command: `npm ci && npm run build`.
   Start command: `npm start`.
2. Environment variables:
   * `MONGODB_URI` — e.g. MongoDB Atlas
   * `SESSION_SECRET` — 48+ random characters
   * `NODE_ENV=production`, `CLIENT_DIST_PATH=../client/dist`, `TRUST_PROXY=1`
   * `ADMIN_BOOTSTRAP_TOKEN` — 16+ random characters, only until the first admin exists
   * Leave `APP_ORIGIN`, `API_ORIGIN` and `GAMES_PUBLIC_ORIGIN` **unset or empty**: the server uses
     Render's `RENDER_EXTERNAL_URL` and serves games from the same domain in an opaque-origin
     sandbox. If you do set them, a bare domain (`creamy-b2e7.onrender.com`) is accepted and
     treated as `https://…`.
   * Storage defaults to **MongoDB GridFS** on Render, so uploaded games and photos survive
     redeploys and free-tier restarts (Render's disk is ephemeral).
3. Deploy, open `https://<service>.onrender.com/admin`, create the owner with the bootstrap token,
   then remove `ADMIN_BOOTSTRAP_TOKEN`.
4. Upload games in **Admin → Games** (for Burger Tower use `game-packages/dist/burger-tower.zip`
   and the settings in `game-packages/burger-tower/README.md`).

**Same-domain sandbox notes:** games run with a unique opaque origin, so they cannot read Creamy
Bites cookies or call its API as the visitor. Their own `localStorage` is unavailable (Creamy Bites
still stores scores and bests), and images a game draws into a canvas must be loaded with
`crossOrigin = 'anonymous'` (game files are served with `Access-Control-Allow-Origin: *`).
For the strongest isolation, add a custom games domain later and set `GAMES_PUBLIC_ORIGIN`.

## Requirements

* Node.js 22+ (tested on 24), MongoDB 7+ (Atlas works), a persistent disk for `storage/`.
* `sharp` downloads a prebuilt binary for the target platform during `npm install`.

## Steps

```bash
git clone <repo> creamy-bites && cd creamy-bites
npm ci
cp .env.example server/.env        # then edit values (see below)
npm run build                      # builds server (dist/) and client (client/dist)
npm start                          # node server/dist/index.js
```

Required settings in `server/.env`:

* `MONGODB_URI`, `SESSION_SECRET` (48+ random chars)
* `APP_ORIGIN=https://creamybites.example`, `API_ORIGIN` (same), `GAMES_PUBLIC_ORIGIN=https://games.creamybites.example`
* `CLIENT_DIST_PATH=../client/dist`, `TRUST_PROXY=1` behind a proxy/load balancer
* storage paths on a persistent volume
* `ADMIN_BOOTSTRAP_TOKEN` for first setup — open `/admin`, create the owner, then remove the token.
  Alternatively: `npm run admin:create -- owner "Owner Name"` (prompts for the password).

Do **not** set `GAMES_PORT` in production; the games hostname is routed to the same process by
`Host`. Make sure your proxy forwards the original `Host` header.

### Reverse proxy example (Caddy)

```
creamybites.example, games.creamybites.example {
  reverse_proxy 127.0.0.1:4000
}
```

### Platform notes

* **Render / Railway / Fly.io** — one web service, start command `npm start`, attach a disk at the
  storage path, add both custom domains.
* Run a single instance unless you move uploads to object storage and rate limits to a shared store.

## Café-only play (Wi-Fi)

Admin → **Café play** decides whether games can be played anywhere (the default) or only on the
café Wi-Fi. Menu, leaderboards and challenges stay open to everyone either way.

When **Only allow play on the café Wi-Fi** is on, phones on the café Wi-Fi can play; everyone else
(including mobile data) sees “Join the café Wi-Fi” with a *try again* button.

How the café Wi-Fi is recognised: one device stays on the café Wi-Fi with the **Wi-Fi beacon**
page (`/counter`) open — the shop PC, a tablet or an old phone. Every 30 seconds it checks in, and
the server remembers the café's public internet address (IPv4 exactly, IPv6 by its /64 prefix).
Home broadband addresses change, so the beacon keeps the record fresh; the record expires after the
*network memory* time if the beacon stops (raise it if the device is switched off at night). Cafés
with a fixed address can instead tap **Trust the network I'm on now** while on the café Wi-Fi.

Set-up:

1. Admin → Café play → **Create beacon link**. The link is shown once; open it on the café device
   *while it's on the café Wi-Fi* (the secret moves from the address bar into the device's
   storage). Leave the tab open — it doubles as a “Join our Wi-Fi & play” display, with a QR that
   simply opens the games page, and keeps the screen awake where the browser supports it.
2. Enter the Wi-Fi name customers see (e.g. `CREAMY BITES`), then switch on **Only allow play on
   the café Wi-Fi**.
3. From a phone on the café Wi-Fi, open Café play and check “Your connection right now” says
   *recognised as the café*.

Notes:

* The server needs the visitor's real IP. On Render this comes from `cf-connecting-ip`; behind
  another proxy set `TRUST_PROXY` (or `CLIENT_IP_HEADER` for a header your proxy always overwrites).
* Some providers send one connection out through several neighbouring addresses (the café's
  “Your connection right now” changes between e.g. `103.174.117.135` and `.144`). Then switch on
  **Café internet uses several addresses** so the whole `103.174.117.x` range counts as the café.
* Anyone sharing the café's public address can play — that is the café Wi-Fi. Mobile data uses the
  carrier's addresses, so it never matches. A phone with a VPN or iCloud Private Relay appears to
  come from elsewhere; the lock screen tells customers to switch those off.
* While café-only is on, game files are only served through signed links that expire after
  6 hours; the open `/g/` links return 403.

## Local development

```bash
npm install
npm run dev:memory --workspace server   # in-memory MongoDB (no install needed), API :4000, games :4001
npm run dev:client                      # Vite on :5173 (proxies /api and /media)
```

`npm run dev:seed --workspace server` does the same and publishes protocol test-harness entries
(clearly named “Test Game”) plus an admin `e2e-admin` / `e2e-password-12345` — for local testing
only. With a real MongoDB, use `npm run dev:server` and a `server/.env`.

## Tests

```bash
npm test                 # server (Vitest + in-memory MongoDB) and client unit tests
npm run test:e2e         # Playwright: builds the client, starts a seeded server, runs all viewports
npx playwright show-report
```

Screenshots for every route × viewport are written to `test-results/screens/`. Lab web-vitals are
written to `test-results/web-vitals-*.json`.

## Before going live — manual checks on real phones

Automated viewport tests don't replace devices. Check on Android Chrome and iOS Safari: keyboard
behaviour on the name field, safe areas (notch/home indicator), address-bar show/hide on the game
screen, touch controls, orientation changes, fullscreen (not available on iPhone Safari — the button
is hidden there), and Add to Home Screen.

## Backups

Back up MongoDB and the `storage/` folder together (game packages and media are referenced by id).
