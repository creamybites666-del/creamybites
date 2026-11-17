# Mobile design system

Designed at 320–430 px first, then expanded. Visual direction follows the owner's reference mock-up:
soft strawberry-pink canvas, round gold-ringed logo badge, large serif headings, white rounded
cards, pink pill buttons.

## Brand tokens (`client/src/styles/index.css`)

| Token | Value | Use |
|---|---|---|
| `--cb-strawberry` | `#E75480` | brand accent, active icons, decorations |
| `--cb-strawberry-dark` | `#D94372` | hover |
| `--cb-strawberry-ink` | `#C2356A` | links/labels on light surfaces (5.2:1 on white) |
| `--cb-blush` / `--cb-soft-pink` / `--cb-light-pink` | `#FFF0F5` / `#FCE4EC` / `#F8D3E0` | surfaces, borders |
| `--cb-cream` | `#FFF9F2` | logo badge, light surfaces |
| `--cb-berry-text` | `#542B3A` | text (11:1 on cream) |
| `--cb-muted-text` / `--cb-muted-strong` | `#896B76` / `#7A5C67` | secondary text (≥4.5:1 on their surfaces) |
| `--cb-gold` | `#C9A45C` | logo ring, trophies — accent only |

Primary buttons use a strawberry gradient (`#E2577F → #C93A69`) with bold text.

Spacing: `--cb-page-padding: clamp(12px, 4vw, 24px)`, `--cb-card-radius: 18px`,
`--cb-section-gap: clamp(24px, 6vw, 44px)`, `--cb-control-height: 48px`,
`--cb-bottom-nav-height: 64px`. Safe areas via `env(safe-area-inset-*)`.

Type: Fraunces (display) + DM Sans (body), self-hosted variable fonts. Body 15 px (16 px ≥ 768 px);
form inputs 16 px (no iOS zoom). Headings use `clamp()`.

## Breakpoints (content-driven)

| Width | Change |
|---|---|
| < 360 | bottom-nav label “Ranks”, tighter gaps |
| ≥ 390 (`phone:`) | slightly larger card padding/type |
| ≥ 600 | game grid 3 columns |
| ≥ 640 | modals become centred dialogs |
| ≥ 768 | home: challenge/leaderboard side by side |
| ≥ 1024 (`lg:`) | desktop top navigation, bottom nav hidden, featured + “Our Games” row, 4-column grid, 3-panel row |

## Components

`MobileHeader`, `MobileBottomNavigation` (`client/src/mobile/Navigation.tsx`) · `MobileGameCard`,
`MobileFeaturedGame`, `GameTile`, `GameGrid` (`GameCards.tsx`) · `PlayerNameForm` with
`PlayerAvatarSelector` (`PlayerForm.tsx`) · `LeaderboardRow`, `RankBadge` · `ChallengeCard` ·
`ResponsiveModal` / `ConfirmDialog` (native `<dialog>`, bottom sheet on phones) ·
`GameLoadingScreen`, `GameErrorScreen`, `RotateNotice`, `DirectionPad` (`games/GameScreens.tsx`) ·
`EmptyState`, `ErrorState`, skeletons · `LogoBadge`, `LogoFull`, `CupcakeIllustration`.

## Rules

* Touch targets ≥ 44 × 44 px (tested for the bottom nav); no hover-only content.
* No fixed widths for content; grids use `minmax(0, 1fr)`. Fieldsets reset `min-width` so horizontal
  scrollers can't widen the page.
* The selected state never relies on colour alone (aria-current/aria-pressed + weight/fill/check).
* Focus rings are always visible (`:focus-visible`). `prefers-reduced-motion` disables animation.
* Never disable zoom; the viewport meta is `width=device-width, initial-scale=1, viewport-fit=cover`.
* The keyboard: inputs scroll into view after the visual viewport resizes (`revealOnFocus`),
  using normal browser resizing first; the VirtualKeyboard API is not required.
* Games open full screen: every Play button (`PlayLink`) requests full screen on the same tap and
  locks orientation for portrait/landscape games; direct links show a "Tap to play full screen"
  prompt (browsers require a tap); leaving the player exits full screen. iPhone Safari has no page
  full screen, so the player fills the viewport there.
* Game screen: `100dvh` with a `100vh` fallback, no site navigation, slim top bar; score bar moves
  into the top bar on short landscape screens; D-pad sits beside the game in landscape.
* The original logo is never redrawn: the header uses the original artwork in a round badge.
