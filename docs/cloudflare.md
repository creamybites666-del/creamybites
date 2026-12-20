# Cloudflare: games and 3D menu on one domain

One Cloudflare Worker (`creamybites`) serves your whole domain:

| Address | What opens | Who can use it |
| --- | --- | --- |
| `https://your-domain/games` (and `/`) | The games site. The Worker passes it through to the Render game server. | Anyone can browse. Games **play only on the café Wi-Fi**. |
| `https://your-domain/menu` | The 3D & AR menu. Links like `/menu?dish=7` also work. | Everyone, anywhere (never locked). |
| `https://your-domain/menu/admin` | Menu staff page (dishes, prices, models) | Staff, using the menu admin password |
| `https://your-domain/admin` | Games admin (games, café Wi-Fi, leaderboards) | Staff, using the games admin login |

Render keeps running exactly as before. `https://creamy-b2e7.onrender.com` still works.
Games, scores, players and the café Wi-Fi settings all live on Render (MongoDB), so both
addresses show the same games.

```
customer ──► Cloudflare Worker ──┬─ /menu/*  → 3D menu files + menu data (D1)
                                 └─ else     → Render game server (with the customer's real IP)
```

## Why there is a shared secret

When the Worker asks Render for a page, Render sees **Cloudflare's** address, not the customer's.
So the Worker sends the customer's real address in a header (`x-cb-client-ip`). Render only
believes that header when it comes with a secret that both sides know. Without the secret,
nobody could unlock the games from Cloudflare. With a wrong secret, a faked address is ignored.

## One-time setup

### 1. Make a secret

Run this in PowerShell and copy the result. Keep it private.

```powershell
[Convert]::ToBase64String((1..32 | ForEach-Object { Get-Random -Maximum 256 }))
```

### 2. Render → creamy-b2e7 → Environment

Add `EDGE_PROXY_SECRET` and paste the secret, then save. Render redeploys on its own.

### 3. Deploy the Worker

**From this PC (simplest):**

```powershell
npx wrangler login
```

```powershell
npx wrangler deploy
```

Wrangler builds the 3D menu (`npm ci --prefix menu-3d && npm run build:cloudflare`), creates
the D1 database on the first deploy and uploads everything.

**Or from GitHub:** go to Cloudflare dashboard → Workers & Pages → Create → Import a repository.
Pick this repository, branch `main`, root directory `/`. Leave the build command empty and use
`npx wrangler deploy` as the deploy command. If installing the server's test tools is slow there,
add the build variable `MONGOMS_DISABLE_POSTINSTALL=1`.

### 4. Worker → Settings → Variables and Secrets

| Name | Type | Value |
| --- | --- | --- |
| `GAMES_EDGE_SECRET` | Secret | The same secret as in step 1 |
| `MENU_ADMIN_PASSWORD` | Secret | The menu staff password (12+ characters, letters and numbers) |
| `GAMES_ORIGIN` | Text (already in `wrangler.jsonc`) | `https://creamy-b2e7.onrender.com` |
| `MENU_ADMIN_USERNAME` | Text (optional) | Menu staff username. The default is `creamybites`. |

### 5. Your domain

Worker → Settings → Domains & Routes → Add → Custom domain. Enter your domain (for example
`creamybites.in`). The domain must already be on your Cloudflare account. Until then the
Worker also works on its `*.workers.dev` address.

### 6. Check the café Wi-Fi (on CREAMY BITES 2)

1. Open `https://your-domain/api/play/access`. It should show `"allowed":true,"via":"wifi"`.
2. Open `https://your-domain/games` and play a game.
3. On mobile data, the games page shows "Games unlock on the café Wi-Fi", but `/menu` still works.

No café network needs to be added again. The trusted networks are stored on Render and apply to
both addresses.

## Uploading new dish photos and models (optional)

Editing existing dishes works straight away. To upload **new** photos or 3D models from
`/menu/admin`, create an R2 bucket (Cloudflare → R2 → Create bucket, for example
`creamybites-menu`). Then add this line to `wrangler.jsonc`, next to `d1_databases`, and deploy again:

```jsonc
"r2_buckets": [{ "binding": "BUCKET", "bucket_name": "creamybites-menu" }]
```

## Notes

* **Render free plan:** a sleeping Render service takes about a minute to wake. The first games
  visit after a quiet period can be slow on both addresses. The 3D menu is not affected.
* **Build and test locally:**

  ```powershell
  npm run build:cloudflare
  ```

  ```powershell
  node tests/worker.mjs
  ```

  The local preview `npx wrangler dev` reads local secrets from `.dev.vars`, which Git ignores.
* **Files:** `cloudflare/worker.mjs` (routing and pass-through), `cloudflare/menu.mjs` (menu data),
  `menu-3d/` (the 3D menu app, built with base `/menu/`) and `wrangler.jsonc`. On Render the
  matching code is `server/src/services/edge.ts`.
