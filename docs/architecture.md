# Architecture

```
            ┌─────────────── your-domain (one Cloudflare Worker: cloudflare/worker.mjs) ───────────────┐
 Browser ──▶│ /menu/*      → 3D & AR menu (menu-3d/, cloudflare/menu.mjs)                                │
            │ /api/*       → games JSON API (server/src/app.ts): guest, sessions, leaderboards, admin   │
            │                same-origin CSRF check · D1-backed rate limits · no-store for admin        │
            │ /g /s /p/*   → uploaded game files (D1 file store), CSP "sandbox" → opaque origin (gameHost.ts)   │
            │ /media/*     → uploaded photos (D1 file store, WebP)                                  │
            │ /            → client/dist (React SPA; the Worker injects the LCP image preload for "/")  │
            └──────────────┬───────────────────────────────────────────────┬──────────────────────────┘
                           │ D1 (SQLite): games, players, scores, admins…  │ + files: d1Files.ts (or R2 if BUCKET is bound)
```

## Repository layout

```
client/      React 19 + Vite + TypeScript + Tailwind 4 + React Router (mobile-first SPA)
  src/services/uploads.ts  opens game ZIPs and resizes photos in the admin's browser
  src/games/               postMessage protocol, iframe bridge, player screens
  src/pages/               customer pages (lazy-loaded) and admin/ (lazy-loaded)
server/      the games Worker code (TypeScript, Web APIs only, Zod 4)
  src/app.ts               routes, request context, site shell and security headers
  src/api/                 route handlers (public, guest, sessions, play, admin…)
  src/db.ts                D1 schema (created on first use) and row helpers
  src/gameHost.ts          serves game files in a sandbox
  src/packageRules.ts      game ZIP rules, shared with the admin page
  src/dev/                 Node stand-ins for D1/R2/assets, local server, test seed (never deployed)
cloudflare/  the Worker entry (worker.mjs) and the 3D menu API (menu.mjs)
menu-3d/     the 3D & AR menu app
docs/        this documentation + the game SDK
tests/e2e    Playwright responsive, flow and performance tests (run against the Worker)
```

## Key flows

**Guest identity** — `POST /api/guest` creates a guest with a random 256-bit token in an httpOnly,
SameSite=Lax cookie (`cb_guest`, ~400 days). Only the SHA-256 of the token is stored. No email,
phone or password. Public responses never include internal ids.

**Playing** — `/play/:slug` asks `/api/play/launch/:slug` for the game URL (a signed, expiring `/s/`
link in café-only mode). With a guest identity, `POST /api/sessions` returns `{sessionId, nonce}`;
the nonce is stored hashed. The parent sends `CB_INIT` until `CB_READY`. Score messages are checked
in the browser (source window, nonce, session, schema) and again by the server (session owner,
nonce, expiry, plausibility).

**Upload** — the admin page reads the `.zip` with fflate, applies `packageRules.ts`, then:
1. `POST /api/admin/games/:id/packages` with the file list (checked again by the Worker);
2. `PUT …/packages/:pkgId/files/<path>` for each file, streamed into file storage (D1, or R2 if bound) at
   `games/<gameId>/<pkgId>/<path>`;
3. `POST …/packages/:pkgId/finish` — the Worker lists the stored files and checks every file arrived with the
   right size, then marks the version ready. Unfinished uploads are hidden and cleared after 6 h.
Activation and publishing are separate steps. Photos are cropped and resized in the browser
(WebP) and the Worker checks their sizes and file signatures.

**Leaderboards** — per game; best score per player within the period (daily/weekly/monthly/all-time
in `APP_TIMEZONE`, weeks start Monday) using SQL window functions; hidden players and scores are
excluded. `scoreOrder` supports “lower is better”.

**Challenges** — progress updated on `session_started`, `score` and `completed` events. There are no
rewards, points, coupons or currencies anywhere in the data model.

**Bakery content** — site content (hero, story + photos, visit details, Instagram, banners) is one
JSON document in `app_settings`; menu categories and items are tables. Nothing is invented.

## Workers Free plan budget

Each request does a handful of D1 queries (well under the 50 allowed) and little CPU: ZIP
extraction and image resizing run in the admin's browser, and passwords use PBKDF2 with 10,000
rounds. Settings such as café play and the featured preload are cached in memory for a few seconds.

## Performance choices

* Route-level code splitting; only the homepage ships in the initial bundle.
* `<link rel="preload">` for the first API calls, and a Worker-injected image preload for the
  featured thumbnail on `/`.
* Self-hosted variable fonts, responsive WebP thumbnails with reserved aspect ratios, lazy images
  below the fold, game iframes only on `/play`.
* Hashed assets are cached for a year; the service worker caches the app shell only.
