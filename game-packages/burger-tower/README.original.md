# Burger Tower

A cute, pink-cafe burger-stacking game that runs in any modern browser, on a phone or
a computer. Presented by **Creamy Bites**.

You are the customer: your two hands hold a plate at the bottom of the screen. A rope
swings each ingredient overhead like a pendulum. Tap to let go: the ingredient flies
with the swing's momentum and lands on your burger. Stack it as tall as you can.

## How to play

- **Tap or click anywhere** to let go of the swinging ingredient.
- **Grades:** PERFECT (+3, plus a streak bonus), YUMMY (+2) or WOBBLY (+1). Off-centre
  layers stay offset, so the tower leans and sways.
- **Hearts:** you start with 3 and a miss costs one. Win one back every 15 layers.
  Lean too far and the tower topples. When you're out of hearts, the top bun crowns
  your burger and the results appear.
- **Surprises:** now and then the burger burps or an ingredient gets the hiccups.
- **Levels:** pick EASY, MEDIUM or HARD on the welcome screen. The game remembers your
  choice and keeps a separate best score for each level.
- **Landing guide:** a ring on the burger shows where the piece will land if you let go
  now: gold = perfect, white = caught, red = miss. It's always on in Easy and appears for
  the first 3 drops in Medium and Hard.
- **Keyboard:** Space/Enter lets go, starts a game and replays; ←/→ change the level on
  the welcome screen; Esc or P pauses.
- **Demo:** add `#demo` to the URL to watch the game play itself.

## Files

```
Web/
  index.html        The game: one ready-to-host page (generated, don't edit by hand)
  index.src.html    Page source: screens, layout and styles
  src/core.js       3D ingredient, plate, table and hand-shadow models; scoring rules
  src/game.js       Game loop, crane swing, camera, sounds, screens and input
  img/              Logo, mascot, button icons and the customer's hands (Hands.webp)
  audio/            Sound effects and the cafe music loop
Tools/build_web.py  Builds Web/index.html from the sources
netlify.toml        Netlify deploy settings (publishes the Web/ folder)
```

The 3D scene uses [three.js](https://threejs.org) 0.160.0, loaded from the jsDelivr CDN.
Everything else (models, icons, sounds) is in this repository.

## Run it locally

```
python3 -m http.server -d Web 8000
```

Then open http://localhost:8000. A local server is needed because the page loads its
sounds with `fetch`; opening `index.html` directly works, but silently.

## Edit it

Edit `Web/src/*.js` or `Web/index.src.html`, then rebuild the page:

```
python3 Tools/build_web.py
```

## Publish it

- **Netlify:** connect the repository; `netlify.toml` publishes the `Web/` folder.
- **Any other static host:** copy the contents of `Web/` to the site root.
- **Sub-folder hosting** (for example GitHub Pages at `/<repo>/`): the page sets
  `<base href="/">`, so change or remove that line in `Web/index.src.html` and rebuild.
