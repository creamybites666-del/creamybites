# Architecture

```
            ┌───────────────────────── creamybites.example (APP_ORIGIN) ─────────────────────────┐
 Browser ──▶│ Express: Helmet CSP · rate limits · same-origin CSRF check                          │
            │  /            → client/dist (React SPA, server injects LCP image preload for "/")   │
            │  /api/*       → JSON API (guest, sessions, leaderboards, content, admin)            │
            │  /media/*     → uploaded thumbnails/photos (WebP, immutable)                         │
            └──────────────────────────────┬──────────────────────────────────────────────────────┘
                                           │ MongoDB (Mongoose)
            ┌──── games.creamybites.example (GAMES_PUBLIC_ORIGIN) ─────┐
 iframe ───▶│ gamesApp: static files of the ACTIVE version of PUBLISHED │   same process, routed by Host
            │ games only (/g/…), signed previews (/p/…), strict CSP,    │   (or GAMES_PORT locally)
            │ frame-ancestors = APP_ORIGIN, no cookies, no API           │
            └────────────────────────────────────────────────────────────┘
```

## Repository layout

```
client/   React 19 + Vite + TypeScript + Tailwind 4 + React Router (mobile-first SPA)
  src/mobile/      mobile component library (header, bottom nav, cards, player form…)
  src/components/  shared UI (logo, modal/bottom sheet, states, images, footer)
  src/games/       postMessage protocol, iframe bridge, player screens
  src/pages/       customer pages (lazy-loaded) and admin/ (lazy-loaded)
server/   Express 5 + TypeScript + Mongoose 9 + Zod 4
  src/models/      GuestPlayer, Game, GamePackage, GameSession, Score, Challenge(+Progress),
                   Admin(+AdminSession, AuditLog), Bakery (MenuCategory, MenuItem, SiteContent)
  src/services/    zip validation, storage, images, leaderboards, scoring, challenges, crypto
  src/controllers/ route handlers; src/routes/index.ts wires them
  src/gamesApp.ts  the isolated game host
docs/     this documentation + the game SDK
tests/e2e Playwright responsive, flow and performance tests
```

## Key flows

**Guest identity** — `POST /api/guest` creates a `GuestPlayer` with a random 256-bit token in an
httpOnly, SameSite=Lax cookie (`cb_guest`, ~400 days). Only the SHA-256 of the token is stored.
No email, phone or password. Public responses never include internal ids.

**Playing** — `/play/:slug` loads game details (`launchUrl` on the games origin). If the visitor has
a guest identity, `POST /api/sessions` returns `{sessionId, nonce}`; the nonce is stored hashed. The
iframe loads; the parent sends `CB_INIT` (exact target origin) until `CB_READY`. Score messages are
validated on the client (origin, source, nonce, session, schema) and re-validated by the server
(session ownership, nonce, expiry, plausibility). Without a name, games are fully playable but
scores aren't saved.

**Upload** — Multer streams the ZIP to `UPLOAD_STAGING_PATH`; `zipService` validates every entry and
extracts with a live byte counter into a staging folder, which is then moved to
`GAME_STORAGE_PATH/<gameId>/<packageId>/`. A `GamePackage` records the version, file list stats,
HTML entry candidates and SHA-256. Activation and publishing are separate steps.

**Leaderboards** — per game only; best score per player within the period
(daily/weekly/monthly/all-time, computed in `APP_TIMEZONE`, weeks start Monday), hidden players and
hidden scores excluded, paginated. `scoreOrder` supports “lower is better”.

**Challenges** — event-driven progress (`session_started`, `score`, `completed`) for four kinds of
goals. There are no rewards, points, coupons or currencies anywhere in the data model.

**Bakery content** — `SiteContent` singleton (hero text, story + photos, visit details, Instagram
URL, banners) and `MenuCategory`/`MenuItem`. Everything starts empty; the UI shows “coming soon”
states rather than invented information. There is no cart, ordering or payment.

## Performance choices

* Route-level code splitting; only the homepage ships in the initial bundle (~114 KB gzip JS).
  Zod/React Hook Form and Framer Motion load only with the admin and game-player chunks.
* `<link rel="preload" as="fetch">` for `/api/home`, `/api/guest/me`, `/api/config`, and a
  server-injected `<link rel="preload" as="image">` for the featured thumbnail on `/`.
* Self-hosted variable fonts (`font-display: swap`), responsive WebP thumbnails with reserved
  aspect ratios (no layout shift), lazy images below the fold, game iframes only on `/play`.
* Service worker caches the app shell, hashed assets and media; it never caches `/api` or games.
* Indexes on every leaderboard/session query path.
