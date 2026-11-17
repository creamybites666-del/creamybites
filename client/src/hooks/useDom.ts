import { useEffect, useState, useSyncExternalStore } from 'react';

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mql = window.matchMedia(query);
      mql.addEventListener('change', cb);
      return () => mql.removeEventListener('change', cb);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

export const DESKTOP_QUERY = '(min-width: 1024px)';

export function useDocumentTitle(title: string | null | undefined) {
  useEffect(() => {
    if (!title) return;
    const prev = document.title;
    document.title = `${title} · Creamy Bites`;
    return () => {
      document.title = prev;
    };
  }, [title]);
}

/**
 * When a text field gains focus on a touch device, wait for the on-screen keyboard to resize the
 * visual viewport and then make sure the field (and its validation message) is visible above it.
 * Uses normal browser behaviour first; VisualViewport only as an enhancement.
 */
export function revealOnFocus(el: HTMLElement | null) {
  if (!el) return;
  const run = () => {
    const vv = window.visualViewport;
    const rect = el.getBoundingClientRect();
    const viewportHeight = vv ? vv.height : window.innerHeight;
    const bottomNav = window.matchMedia('(min-width: 1024px)').matches ? 0 : 80;
    const visibleBottom = viewportHeight - bottomNav;
    if (rect.bottom + 72 > visibleBottom || rect.top < 64) {
      el.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    }
  };
  if (window.visualViewport) {
    const vv = window.visualViewport;
    const onResize = () => {
      vv.removeEventListener('resize', onResize);
      run();
    };
    vv.addEventListener('resize', onResize);
    window.setTimeout(() => {
      vv.removeEventListener('resize', onResize);
      run();
    }, 350);
  } else {
    window.setTimeout(run, 300);
  }
}

export function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** True while an on-screen keyboard is likely open (visual viewport noticeably shorter). */
export function useKeyboardOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => setOpen(window.innerHeight - vv.height > 150);
    vv.addEventListener('resize', update);
    return () => vv.removeEventListener('resize', update);
  }, []);
  return open;
}
