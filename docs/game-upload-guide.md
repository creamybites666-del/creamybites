# Game upload guide (for the Creamy Bites admin)

No code changes are needed to add a game. Everything happens in **Admin → Games** and works on a
phone.

## 1. Prepare the ZIP

* Include the game's HTML entry file and all its assets (CSS, JS, images, sounds, fonts, JSON…).
* Assets must be referenced with **relative paths**.
* Allowed file types: `html htm css js mjs json map wasm txt xml csv md png jpg jpeg gif webp avif svg
  ico bmp mp3 ogg oga wav m4a aac flac mp4 webm ogv woff woff2 ttf otf eot glb gltf bin atlas fnt
  tmx tsx ktx2 basis data pck unityweb br gz`.
* Not allowed: server-side scripts (`.php`, `.py`, `.sh`, …), executables, symbolic links,
  encrypted ZIPs, absolute paths or `..` in paths. Hidden files (`.git`, `.env`, `__MACOSX`) are
  skipped automatically.
* Limits (configurable): ZIP ≤ `MAX_GAME_ARCHIVE_MB` (50 MB), unpacked ≤ `MAX_GAME_EXTRACTED_MB`
  (150 MB), ≤ `MAX_GAME_FILE_COUNT` (2000) files. The unpacked size is measured while extracting,
  so “zip bombs” are rejected.

## 2. Create the game

1. **Admin → Games → New game**.
2. Fill in name (slug is generated), short description (shown on cards), description, how to play,
   category, preferred orientation, mobile support and controls.
3. Choose **Score integration**:
   * *No score tracking* — just for fun.
   * *Casual scores* — the game reports scores with the SDK; set plausibility limits (max score,
     minimum seconds, max points per second) if you know them.
   * *Server-verified* — only selectable when a developer has registered a validator.
   * *Leaderboard levels* (optional) — for games with difficulty levels, add one row per level
     (id + label). Each level gets its own leaderboard.
4. **Create game & continue**.

## 3. Upload, preview, go live

1. **Thumbnail** — upload a JPEG/PNG/WebP/AVIF; it's cropped to 4:3 and converted to responsive WebP.
2. **Game package** — choose the ZIP, optionally label it (e.g. “Launch build”), tap **Upload
   package**. A progress bar shows upload and validation. Each upload becomes a new **version**.
3. Check the **HTML entry file** (the uploader suggests `index.html`; pick another if needed).
4. **Preview** opens the version in the same sandbox players use (signed link, valid 30 minutes —
   works before publishing).
5. **Make live** activates the version. Older versions stay as *Previous* for one-tap rollback.
6. **Publish to library** — the game appears in the library and on the homepage immediately.

Unpublish at any time. To delete a game, unpublish it first. Deleting an old version removes its
files.

## Common packaging fixes

Games built for their own website often need small changes before upload:

* **`<base href="/">`** — remove it; Creamy Bites serves each version from its own folder.
* **CDN libraries or Google Fonts** — bundle them into the ZIP (the sandbox blocks outside servers).
* **Scores** — add the SDK and call `CreamyBites.submitScore(...)` when a run ends.

`game-packages/burger-tower/` shows all three for *Burger Tower* (see its README), and
`node game-packages/make-zip.mjs <folder>` builds an upload ZIP from a package folder.

## Moderation

* **Players** — rename inappropriate nicknames, hide a player from leaderboards, or delete their data.
* **Scores** — hide suspicious scores (they disappear from leaderboards) or delete them.
* **Audit log** (Security & audit) — every admin action is recorded.
