/**
 * Full-screen helpers for the game player.
 *
 * Browsers only allow full screen from a user gesture, so `enterGameFullscreen()` is called
 * synchronously inside the "Play Now" tap, before the router moves to /play/:slug. The whole
 * document goes full screen, so the player page (a same-document route) renders inside it.
 * iPhone Safari has no Fullscreen API for pages; there the player simply fills the viewport.
 */
type FsDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitFullscreenEnabled?: boolean;
  webkitExitFullscreen?: () => Promise<void> | void;
};
type FsElement = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };

/** True while full screen was started by the game player (so we only exit what we entered). */
let enteredByPlayer = false;
/** A request is in flight (the player page may render before the browser switches). */
let pending = false;
/** Number of mounted game players (React StrictMode mounts twice in development). */
let activePlayers = 0;

export function canFullscreen() {
  if (typeof document === 'undefined') return false;
  const d = document as FsDocument;
  return !!(d.fullscreenEnabled || d.webkitFullscreenEnabled);
}

export function isFullscreen() {
  const d = document as FsDocument;
  return !!(d.fullscreenElement || d.webkitFullscreenElement);
}

/** Must be called from a click/tap handler. Never throws. */
export function enterGameFullscreen(orientation?: string) {
  if (!canFullscreen() || isFullscreen()) return;
  const el = document.documentElement as FsElement;
  try {
    const result = el.requestFullscreen ? el.requestFullscreen({ navigationUI: 'hide' }) : el.webkitRequestFullscreen?.();
    enteredByPlayer = true;
    pending = true;
    Promise.resolve(result)
      .then(() => lockOrientation(orientation))
      .catch(() => {
        enteredByPlayer = false;
      })
      .finally(() => {
        pending = false;
      });
  } catch {
    enteredByPlayer = false;
    pending = false;
  }
}

export function lockOrientation(orientation?: string) {
  if (orientation !== 'portrait' && orientation !== 'landscape') return;
  const so = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
  so?.lock?.(orientation).catch(() => {
    /* not supported on this device (e.g. desktop) */
  });
}

/** Leaves full screen if the player started it (e.g. when the player page closes). */
export function exitGameFullscreen(force = false) {
  if (!isFullscreen() || (!enteredByPlayer && !force)) return;
  enteredByPlayer = false;
  const d = document as FsDocument;
  try {
    screen.orientation?.unlock?.();
  } catch {
    /* ignore */
  }
  try {
    const r = d.exitFullscreen ? d.exitFullscreen() : d.webkitExitFullscreen?.();
    Promise.resolve(r).catch(() => {});
  } catch {
    /* ignore */
  }
}

export function fullscreenPending() {
  return pending;
}

/**
 * Called when the game player mounts. Locks orientation if the page is (or is becoming) full
 * screen, and returns a release function that leaves full screen once no player is mounted.
 */
export function holdFullscreenForPlayer(orientation?: string) {
  activePlayers += 1;
  if (isFullscreen()) {
    enteredByPlayer = true;
    lockOrientation(orientation);
  }
  return () => {
    activePlayers -= 1;
    window.setTimeout(() => {
      if (activePlayers === 0) exitGameFullscreen();
    }, 50);
  };
}
