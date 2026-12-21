# Security

## Game isolation

* Uploaded games are served from `/g/…`, `/s/…` and `/p/…` on the site's own domain, always with
  `Content-Security-Policy: … sandbox allow-scripts allow-pointer-lock`, and loaded in an iframe
  **without** `allow-same-origin`. The browser gives the game a unique opaque origin (`null`), even
  when its URL is opened directly, so game code cannot read Creamy Bites cookies or storage, or call
  the API as the player. The API rejects writes with `Origin: null`.
* The rest of the game CSP: only its own files (no external network), `form-action 'none'`,
  `frame-src 'none'`, `frame-ancestors <site origin>`; plus `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: no-referrer` and a restrictive `Permissions-Policy`. No cookies are set.
* Only the active version of a published game is served under `/g/…` (switched off in café-only
  mode). Admin previews use HMAC-signed, 30-minute links under `/p/…`.

## Upload validation (`server/src/packageRules.ts`)

The admin page and the Worker apply the same rules: an extension allow-list of static web assets,
no absolute paths, `..`, backslashes, drive letters or control characters, no duplicate names,
hidden files skipped, limits on file count, single-file size and total size. The Worker checks the
file list before accepting any file, accepts only listed paths with the declared byte length, and
checks that every file arrived before the version can be used. Nothing uploaded runs on the server.
Photo uploads must be WebP/JPEG/PNG (checked by file signature) in the expected sizes and shape.

## postMessage protocol

The client checks `event.source`, protocol version, nonce, session id and a Zod schema. The server
re-checks session ownership, hashed nonce, expiry and plausibility. Client-reported scores are
labelled **casual**; “server-verified” requires a real server-side validator.

## Authentication

* **Players** — anonymous guest cookie (random 256-bit token, stored hashed, httpOnly, SameSite=Lax,
  Secure over HTTPS). Players can delete all their data from the Profile page.
* **Admins** — PBKDF2-SHA256 password hashes (10,000 rounds, to fit the Workers Free plan's CPU
  limit — use long passwords), server-side sessions (hashed token, 12 h, httpOnly,
  SameSite=Strict), lockout after 8 failed attempts (15 min), login rate limit, timing-safe
  comparisons. The first admin is created with a one-time bootstrap token (disabled once an admin
  exists).
* **CSRF** — every state-changing `/api` request must come from the site's own origin (Origin
  header / `Sec-Fetch-Site`), on top of SameSite cookies.

## HTTP hardening

A strict CSP for the app (`script-src 'self'`, frames only from the site itself and Google Maps,
`frame-ancestors 'none'`), CORP same-site, COOP same-origin, Permissions-Policy, rate limits on
guest creation, score submission and login (counted in D1 per network), JSON body limit 100 KB.

## Café-only play (`server/src/playAccess.ts`)

* Wi-Fi only: a visitor may play when their public IP matches the café network (IPv4 exactly — or
  its a.b.c.x range when "Café internet uses several addresses" is on — IPv6 by /64) reported by
  the Wi-Fi beacon or trusted by an admin. There is no code or pass.
* Enforced on the server: `/api/play/launch/:slug` and `/api/sessions` return `403 cafe_only`, game
  detail responses carry no launch URL, and open game-file links (`/g/…`) are refused. Players get
  HMAC-signed `/s/` links that expire after 6 hours and still check the network on every file.
* The visitor IP is `CF-Connecting-IP`, which Cloudflare sets itself; visitors cannot forge it.
* Beacon key: a random secret stored only as a hash; creating a new link revokes the old one.
* It is a deterrent based on the café's public address, not strong proof of location.

## Data minimisation

No email, phone, password, payment or location data is collected from players. Internal ids are not
exposed on leaderboards. Admin actions are written to an audit log.

## Known limitations

* Casual scores can be forged by a determined player; use moderation tools or a server validator.
* Games cannot use their own `localStorage` (opaque origin); Creamy Bites stores scores and bests.
