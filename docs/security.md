# Security

## Game isolation

* Uploaded games are served **only** from `GAMES_PUBLIC_ORIGIN`, a different origin from the app
  (enforced at start-up in production). Game code therefore cannot read Creamy Bites cookies,
  storage or DOM.
* The iframe sandbox is `allow-scripts allow-same-origin allow-pointer-lock`: no popups/new tabs,
  no top-level navigation, no form submission. `allow-same-origin` is safe here *because* the
  origin is separate, and it lets games use their own `localStorage`.
* Game responses carry: `Content-Security-Policy` (`default-src 'self'`, no external network,
  `form-action 'none'`, `frame-ancestors <APP_ORIGIN>`), `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: no-referrer`, a restrictive `Permissions-Policy`. No cookies are ever set.
* Only the active version of a published game is served under `/g/…`. Admin previews use
  HMAC-signed, 30-minute links under `/p/…`.

### Same-domain sandbox mode

When `GAMES_PUBLIC_ORIGIN` is unset (or equals `APP_ORIGIN`) — e.g. a single Render URL — games are
served from `/g/…` on the app domain with `Content-Security-Policy: sandbox allow-scripts
allow-pointer-lock` and loaded in an iframe **without** `allow-same-origin`. The game gets a unique
opaque origin (`null`), even if its URL is opened directly, so it cannot use Creamy Bites cookies,
storage or same-origin API calls; the API rejects `Origin: null` writes. The parent accepts
messages only from the game iframe's own window with the session nonce.

## Upload validation (`server/src/services/zipService.ts`)

Archive size limit (Multer), entry-count limit, declared **and** actual decompressed byte limits
(zip-bomb safe), rejection of absolute paths, `..`, backslashes, drive letters, control characters,
symlinks, encrypted entries, duplicate names, and any extension outside the static-asset allow-list.
Hidden files are skipped. Extraction happens in a staging folder that is deleted on any failure.
Nothing uploaded is ever executed on the server. Images are decoded and re-encoded by `sharp`
(metadata stripped), so non-images are rejected.

## postMessage protocol

Exact target origins on send; on receive the client checks origin, `event.source`, protocol version,
nonce, session id and a Zod schema. The server re-checks session ownership, hashed nonce, expiry and
plausibility. Client-reported scores are labelled **casual**; “server-verified” requires a real
server-side validator.

## Authentication

* **Players** — anonymous guest cookie (random 256-bit token, stored hashed, httpOnly, SameSite=Lax,
  Secure in production). Players can delete all their data from the Profile page.
* **Admins** — scrypt password hashes, server-side sessions (hashed token, 12 h, httpOnly,
  SameSite=Strict), lockout after 8 failed attempts (15 min), login rate limit, timing-safe
  comparisons, password change signs out other sessions. First admin via a one-time bootstrap token
  (disabled once an admin exists) or `npm run admin:create -- <username>`.
* **CSRF** — every state-changing `/api` request must come from `APP_ORIGIN` (Origin header /
  `Sec-Fetch-Site`), on top of SameSite cookies.

## HTTP hardening

Helmet with a strict CSP for the app (`script-src 'self'`, frames only from the games origin and
Google Maps), `frame-ancestors 'none'`, CORP same-site, Permissions-Policy, rate limits on the API,
guest creation, score submission and login, JSON body limit 100 KB, `x-powered-by` disabled,
`TRUST_PROXY` for correct client IPs.

## Café-only play (`server/src/services/playAccess.ts`)

* Wi-Fi only: a visitor may play when their public IP matches the café network (IPv4 exactly — or
  its a.b.c.x range when "Café internet uses several addresses" is on —
  IPv6 by /64) reported by the Wi-Fi beacon or trusted by an admin. There is no code or pass.
* Enforced on the server: `/api/play/launch/:slug` and `/api/sessions` return `403 cafe_only`, game
  detail responses carry no launch URL, and open game-file links (`/g/…`) are refused. Players get
  HMAC-signed `/s/` links that expire after 6 hours.
* Beacon key: a random secret stored only as a hash; creating a new link revokes the old one.
  Beacon check-ins from private/loopback addresses are ignored in production.
* It is a deterrent based on the café's public address, not strong proof of location: anyone who
  shares that address (the café Wi-Fi) can play, and a signed game link keeps working for its 6 hours.
* The visitor IP comes from `CLIENT_IP_HEADER` (default `cf-connecting-ip` on Render) or the
  trusted proxy chain. Never point it at a header clients can set themselves.

## Data minimisation

No email, phone, password, payment or location data is collected from players. Internal ids are not
exposed on leaderboards. Admin actions are written to an audit log.

## Known limitations

* Casual scores can be forged by a determined player; use moderation tools or a server validator.
* Rate limits are in-memory (per process). Use a shared store if you run several instances.
* Local disk storage requires a persistent volume; add an object-storage provider for multi-instance
  deployments.
