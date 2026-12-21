# Game integration guide — Creamy Bites protocol v1

Creamy Bites hosts **independently built, static browser games**. A game is a folder of HTML/CSS/JS/
assets uploaded as a ZIP. It runs inside a sandboxed `<iframe>` served from a **separate games
origin**, and talks to the Creamy Bites player with `window.postMessage`.

A game works without any integration (scores are simply not tracked). To get scores, personal bests,
leaderboards, pause/resume and on-screen controls, add the SDK.

## Quick start

1. Copy [`sdk/creamy-bites-sdk.js`](sdk/creamy-bites-sdk.js) into your game folder.
2. Include it before your game code:

```html
<script src="creamy-bites-sdk.js"></script>
<script>
  CreamyBites.onInit(({ player, scoreMode }) => {
    // player = { nickname, avatar } or null for anonymous play
    startGame();
  });
  CreamyBites.onPause(() => game.pause());
  CreamyBites.onResume(() => game.resume());
  CreamyBites.onRestart(() => game.restart());

  function onGameOver(score) {
    CreamyBites.submitScore(score); // whole number (time games: milliseconds)
    CreamyBites.complete(score);
  }
</script>
```

3. Zip the folder (the HTML entry file can be at the root or in a sub-folder) and upload it in
   **Admin → Games**.

The SDK is optional — you can implement the messages below directly.

## Runtime environment

| Aspect | Behaviour |
|---|---|
| Origin | a unique opaque origin (`null`): files come from the Creamy Bites domain under `/g/…`, sandboxed by CSP |
| Sandbox | `allow-scripts allow-pointer-lock` — no popups, no top navigation, no forms, no same-origin access |
| CSP | `default-src 'self'`; inline scripts/styles, `eval`, WASM, `blob:` and `data:` are allowed; **no external network** (`connect-src 'self'`) |
| Storage | `localStorage`/IndexedDB are **not** available (opaque origin); Creamy Bites keeps scores and bests |
| Cookies | none are set by the platform |
| Framing | only Creamy Bites may frame the game (`frame-ancestors`) |

Use **relative URLs** for every asset (`assets/sprite.png`, not `/assets/sprite.png`): each version
is served under `/g/<gameId>/<versionId>/`.

## Message envelope

Every message in both directions:

```json
{ "cb": 1, "type": "CB_…", "sessionId": "<string|null>", "nonce": "<string>", "payload": { } }
```

* `cb` — protocol version (`1`).
* `nonce` — random per game launch. The game must echo the nonce it received in `CB_INIT`.
* `sessionId` — echo what `CB_INIT` sent (may be `null` for anonymous play).

Always send to the exact parent origin you received `CB_INIT` from (never `"*"`), and ignore
messages whose `event.source !== window.parent`.

## Parent → game

| Type | Payload | Meaning |
|---|---|---|
| `CB_INIT` | `{ gameId, player: {nickname, avatar} \| null, scoreMode, orientation, controls[], locale }` | Sent after the iframe loads and re-sent every 500 ms until the game replies `CB_READY`. A new `CB_INIT` with a different nonce means a new session started (e.g. the player just entered a name). |
| `CB_PAUSE` | `{}` | Tab hidden or a sheet opened — pause timers and audio. |
| `CB_RESUME` | `{}` | Continue. |
| `CB_RESTART` | `{}` | Player pressed Restart. Reset to the start. (If the game never sent `CB_READY`, the player reloads the iframe instead.) |
| `CB_INPUT` | `{ key: 'up'\|'down'\|'left'\|'right'\|'a'\|'b', pressed: boolean }` | On-screen D-pad (only when the game declares the “On-screen D-pad” control). |
| `CB_SCORE_ACK` | `{ accepted, personalBest?, isNewBest?, message? }` | Result of the last `CB_SCORE_SUBMIT`. |

## Game → parent

| Type | Payload | Meaning |
|---|---|---|
| `CB_READY` | `{}` | Handshake complete. Hides the loading screen. |
| `CB_SCORE_SUBMIT` | `{ score: number, variant?: string }` | A finished run's score. Whole number ≥ 0. For “lower is better” games (times), send milliseconds. `variant` is required when the game declares leaderboard levels (see below). |
| `CB_GAME_COMPLETE` | `{ score?: number }` | The run/level finished (counts toward “finish games” challenges). |
| `CB_GAME_ERROR` | `{ message: string }` | Unrecoverable error — the player shows a friendly error screen with Retry. |

## Validation performed by Creamy Bites

The parent page accepts a message only if **all** of these hold:

1. `event.origin` is the game's opaque origin (`null`);
2. `event.source` is the game iframe's `contentWindow`;
3. `cb === 1` and `type` is a known game→parent type;
4. `nonce` and `sessionId` match the active launch;
5. the payload matches the schema (`score` is finite, 0 – 10¹²).

The server then checks the session belongs to the current guest, is not expired (6 h), the nonce
hash matches, and applies the game's plausibility limits.

## Score modes

| Mode | Meaning |
|---|---|
| `none` | No score tracking. Score messages are ignored. |
| `casual` | Client-reported scores, stored as **casual**. The server enforces: whole numbers, max score, minimum seconds before a score, max points per second, at most 50 submissions per session, ≥ 2 s apart, and for time games the time cannot exceed the session length. These reduce tampering but **cannot prove** a score — a determined player can still forge one. |
| `server` | Only available when a server-side validator is registered for the game's slug (`registerServerValidator` in `server/src/services/scoreValidation.ts`). The game sends a `proof` with its score (via a direct `CB_SCORE_SUBMIT` payload extension) and the validator re-computes or verifies it. Scores are marked **server-verified** only in this mode. |

No validator is shipped, because genuine verification is game-specific (e.g. replaying an input log).

## Leaderboard levels (variants)

A game with difficulty levels can have **one leaderboard per level**, so Easy and Hard scores never
compete. In the admin form add *Leaderboard levels* (e.g. `easy` / Easy, `medium` / Medium,
`hard` / Hard) and report the level with every score:

```js
CreamyBites.submitScore(score, { variant: 'medium' });
```

Scores without a valid level are rejected for such games. Leaderboards, personal bests and the
profile page then show each level separately (Easy / Medium / Hard tabs).

## Orientation & controls

Declare these in the admin form:

* **Preferred orientation** — `any`, `portrait` or `landscape`. Landscape games on a portrait phone
  show a “Rotate your phone” prompt (with “Play anyway”). Fullscreen is optional and requested only
  from a user tap; when allowed, the player also tries to lock orientation.
* **Controls** — touch, tap, swipe, on-screen D-pad, keyboard, mouse/pointer. Shown on the details
  page. Choosing *On-screen D-pad* displays direction + A/B buttons on touch devices, below the game
  in portrait and beside it in landscape, and forwards presses as `CB_INPUT`.

Inside your game, use `touch-action: none` only on the play area, prefer Pointer Events, and keep
critical buttons away from the screen edges.

## Local testing

`server/test/fixtures/protocol-harness/` is a minimal protocol test harness (not a game) used by the
automated tests. Run `npm run dev:seed --workspace server` to start a local server with it
published, then open http://localhost:5173 with `npm run dev:client`.
