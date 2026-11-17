# Burger Tower — Creamy Bites package

Upload-ready build of Burger Tower for the Creamy Bites platform. The original game lives in
`Downloads/Burger-Tower1` and was not modified; this folder is an adapted copy.

## What changed for Creamy Bites

| Change | Why |
|---|---|
| Removed `<base href="/">` | Creamy Bites serves each game version from its own folder; relative paths must stay relative. |
| three.js 0.160.0 bundled in `Web/vendor/three.min.js` (MIT, see `three.LICENSE.txt`) | The game sandbox blocks external servers (no CDN). |
| Fredoka font bundled in `Web/vendor/fonts` (SIL OFL 1.1) | Same — no Google Fonts requests. |
| `Web/src/creamy-bites-sdk.js` + `Web/src/creamy-bites-adapter.js` inlined | Reports each finished run (score + level) and follows pause / resume / restart. |
| `img.crossOrigin = 'anonymous'` on the wall-sign logo image (`Web/src/game.js`) | Keeps the 3D sign working when games run in an opaque-origin sandbox (single-domain hosting). |
| Two small hooks in `Web/src/game.js` (`window.BurgerTower`, `burgertower:finish` event) | Lets the adapter talk to the game without touching game logic. Skipped in `#demo` mode. |

## Admin settings to use

* Category **Arcade**, orientation **Portrait preferred**, controls **Tap, Touch, Keyboard, Mouse / pointer**
* Score integration **Casual scores**, higher is better, label `Score`
* Leaderboard levels: `easy` / Easy, `medium` / Medium, `hard` / Hard
* Entry file `index.html`

## Rebuild

```bash
python Tools/build_web.py        # regenerates Web/index.html from Web/index.src.html + Web/src
node ../make-zip.mjs burger-tower    # writes dist/burger-tower.zip (runtime files only)
```
