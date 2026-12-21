# Deploying Creamy Bites on Cloudflare

Everything runs on Cloudflare. There is no other server: no Render and no MongoDB.

One Cloudflare Worker (`creamybites`) serves the whole domain:

| Address | What opens | Who can use it |
| --- | --- | --- |
| `https://your-domain/` and `/games` | The games site | Anyone can browse. Games **play only on the café Wi-Fi** once you switch that on. |
| `https://your-domain/menu` | The 3D & AR menu (`/menu?dish=7` also works) | Everyone, anywhere. Never locked. |
| `https://your-domain/menu/admin` | Menu staff page (dishes, prices, 3D models) | Staff, with the menu admin password |
| `https://your-domain/admin` | Games admin (games, café Wi-Fi, players, scores) | Staff, with the games admin login |

```
customer ──► Cloudflare Worker ──┬─ /menu/*          3D menu files + menu data
                                 ├─ /api/*           games API (players, scores, admin)
                                 ├─ /g/ /s/ /p/*     uploaded game files (sandboxed)
                                 ├─ /media/*         uploaded photos
                                 └─ everything else  games website
             D1 database "creamybites-menu"  ← games, players, scores, admins, menu
             R2 bucket "creamybites-files"   ← game files, photos, menu media
```

## What it costs

It fits the **Workers Free** plan: 100,000 requests a day, 5 GB of D1 and 10 GB of R2 storage.
Cloudflare may ask you to add a payment card once before it turns on R2, even on the free tier.
Nothing is charged while you stay inside the free limits.

To stay inside the Free plan's limit of about 10 ms of work per request:

* The admin page opens a game's `.zip` **in your browser** and uploads its files one by one.
* The admin page crops and resizes photos **in your browser** before uploading them.
* Admin passwords are hashed with PBKDF2 at 10,000 rounds. That is lighter than the old
  server's hashing, so use a long admin password (16+ characters). The account still locks for
  15 minutes after 8 wrong tries.

## One-time setup

### 1. Turn on R2

Cloudflare dashboard → **R2 Object Storage** → follow the steps to enable it. You don't need to
create a bucket: the first deploy creates it.

### 2. Deploy

**From this PC:**

```powershell
npx wrangler login
```

```powershell
npm run deploy
```

**Or from GitHub (deploys on every push to `main`):** Cloudflare dashboard → Workers & Pages →
`creamybites` → Settings → Build → connect this repository, branch `main`, root directory `/`.
Leave the build command empty and use `npx wrangler deploy` as the deploy command.

Either way, `wrangler deploy` builds the games site and the 3D menu
(`node scripts/package-cloudflare.mjs`), creates the R2 bucket on the first deploy and uploads
everything. The D1 database `creamybites-menu` already exists; its ID is in `wrangler.jsonc`.
The games tables are created inside it automatically on the first visit.

### 3. Add the secrets

Workers & Pages → `creamybites` → **Settings → Variables and Secrets** → Add, type **Secret**:

| Name | Value |
| --- | --- |
| `SESSION_SECRET` | 48+ random characters. Signs game links and previews. |
| `ADMIN_BOOTSTRAP_TOKEN` | 16+ random characters. Needed once, to create the first games admin. |
| `MENU_ADMIN_PASSWORD` | 12+ characters with letters and numbers, for `/menu/admin` (username `creamybites`). |

To make a random value, run this in PowerShell and copy the result:

```powershell
[Convert]::ToBase64String((1..36 | ForEach-Object { Get-Random -Maximum 256 }))
```

Until `SESSION_SECRET` is set, the site loads but every games API call answers
"The games need the SESSION_SECRET secret".

### 4. Your domain

Workers & Pages → `creamybites` → Settings → **Domains & Routes** → Add → Custom domain → your
domain (it must use Cloudflare DNS). Cloudflare sets up HTTPS for you.

### 5. Create the games admin

Open `https://your-domain/admin`. Because no admin exists yet, it asks for the bootstrap token
and a username and password. Afterwards you can delete the `ADMIN_BOOTSTRAP_TOKEN` secret.

### 6. Upload the games again

This is a fresh start: games, players and scores from the old Render site are not copied over.
In **Admin → Games**, add each game, upload its `.zip`, preview it, activate it, add a thumbnail
and publish. For Burger Tower, build the zip with `node game-packages/make-zip.mjs burger-tower`
and use the settings in `game-packages/burger-tower/README.md`.

### 7. Lock games to the café Wi-Fi

On a phone or laptop **connected to the café Wi-Fi**, open **Admin → Café play**:

1. Press **Trust the network I'm on now**.
2. If the café's internet address changes from time to time, turn on **Café internet uses
   several addresses**, and/or link the **Wi-Fi beacon** on a device that stays at the counter.
3. Enter the **Wi-Fi name shown to customers**, then switch on **Only allow play on the café Wi-Fi**.

Visitors elsewhere can still browse games and leaderboards, but the Play button asks them to
join the café Wi-Fi. The 3D menu is never locked.

## Turning off the old Render site

Nothing here talks to Render any more. Once the Cloudflare site works, you can delete the
Render service (and the MongoDB database it used) from their dashboards.

## Settings you can change

`wrangler.jsonc` → `"vars"` (not secret):

| Name | Default | Meaning |
| --- | --- | --- |
| `APP_TIMEZONE` | `Asia/Kolkata` | Day/week/month boundaries for leaderboards and analytics |
| `BLOCKED_NICKNAME_WORDS` | none | Comma-separated words players can't use in names |
| `MAX_GAME_EXTRACTED_MB` | 150 | Largest game (all files together) |
| `MAX_GAME_FILE_COUNT` | 2000 | Most files in one game |
| `MAX_GAME_FILE_MB` | 50 | Largest single file in a game (at most 95) |
| `MAX_IMAGE_UPLOAD_MB` | 8 | Largest resized photo the admin page may send |
| `MENU_ADMIN_USERNAME` | `creamybites` | Username for `/menu/admin` |

## Local development

```powershell
npm install
```

```powershell
npm run build
```

```powershell
npm run dev
```

`npm run dev` runs the same Worker on <http://localhost:4000> in Node, with D1 as a SQLite file
and R2 as a folder in `.local-data/`. Put local secrets in `.dev.vars` (see `.dev.vars.example`).
For live-reloading UI work, also run `npm run dev:client` and open <http://localhost:5173>.

`npm run dev:seed` starts instead with fresh in-memory test data (admin `e2e-admin` /
`e2e-password-12345`). `npx wrangler dev` also works and uses Cloudflare's own local runtime.

## Checks

| Command | What it checks |
| --- | --- |
| `npm run typecheck` | TypeScript, server and client |
| `npm test` | Worker API tests (players, scores, uploads, café Wi-Fi, 3D menu) and client tests |
| `npm run test:e2e` | Browser tests on 13 screen sizes against the Worker |
