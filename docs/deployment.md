# Deployment

One Node process serves the API, the built client, uploaded media **and** (by Host header) the
isolated game origin. You need two hostnames pointing at it, e.g. `creamybites.example` and
`games.creamybites.example`, both with HTTPS.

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
