import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { GameSummary } from '../services/types';
import { cx } from '../utils/format';
import { MobileFeaturedGame } from './GameCards';

const AUTO_MS = 6000;

/**
 * Swipeable spotlight of featured games. The next card peeks in so it's obvious there is more,
 * dots show position, and it auto-advances gently — pausing while the visitor touches, hovers or
 * focuses it, when the tab is hidden, or when they prefer reduced motion.
 */
export function SpotlightCarousel({ games }: { games: GameSummary[] }) {
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const many = games.length > 1;

  const goTo = useCallback((i: number, smooth = true) => {
    const el = track.current;
    if (!el) return;
    const card = el.children[i] as HTMLElement | undefined;
    if (!card) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollTo({ left: card.offsetLeft - el.offsetLeft, behavior: smooth && !reduce ? 'smooth' : 'auto' });
  }, []);

  // Track the visible card from scroll position (works for swipes and programmatic scrolls).
  useEffect(() => {
    const el = track.current;
    if (!el || !many) return;
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const cards = Array.from(el.children) as HTMLElement[];
        const left = el.scrollLeft;
        let best = 0;
        let bestDist = Infinity;
        cards.forEach((c, i) => {
          const d = Math.abs(c.offsetLeft - el.offsetLeft - left);
          if (d < bestDist) {
            bestDist = d;
            best = i;
          }
        });
        setIndex(best);
      });
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      el.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(raf);
    };
  }, [many]);

  // Gentle auto-advance.
  useEffect(() => {
    if (!many || paused) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t = window.setInterval(() => {
      if (document.hidden) return;
      goTo((index + 1) % games.length);
    }, AUTO_MS);
    return () => window.clearInterval(t);
  }, [many, paused, index, games.length, goTo]);

  if (!games.length) return null;
  if (!many) return <MobileFeaturedGame game={games[0]!} />;

  return (
    <section
      className="relative"
      aria-roledescription="carousel"
      aria-label="Featured games"
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onTouchStart={() => setPaused(true)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
    >
      <div
        ref={track}
        className="-mx-[var(--cb-page-padding)] flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-smooth px-[var(--cb-page-padding)] pb-1 [scrollbar-width:none] lg:mx-0 lg:px-0 [&::-webkit-scrollbar]:hidden"
        style={{ scrollPaddingInline: 'var(--cb-page-padding)', overscrollBehaviorX: 'contain' }}
      >
        {games.map((g, i) => (
          <div
            key={g.id}
            className="w-[88%] flex-none snap-start sm:w-[78%] lg:w-full"
            role="group"
            aria-roledescription="slide"
            aria-label={`${i + 1} of ${games.length}: ${g.name}`}
            inert={i !== index ? true : undefined}
          >
            <MobileFeaturedGame game={g} priority={i === 0} className="h-full" />
          </div>
        ))}
      </div>
      <div className="mt-2.5 flex items-center justify-center gap-2">
        <button type="button" className="icon-btn hidden h-9 w-9 lg:inline-flex" aria-label="Previous featured game" onClick={() => goTo((index - 1 + games.length) % games.length)}>
          <ChevronLeft size={18} aria-hidden="true" />
        </button>
        <div className="flex items-center gap-1" role="tablist" aria-label="Choose featured game">
          {games.map((g, i) => (
            <button
              key={g.id}
              type="button"
              role="tab"
              aria-selected={i === index}
              aria-label={`Show ${g.name}`}
              className="flex h-8 min-w-6 items-center justify-center"
              onClick={() => goTo(i)}
            >
              <span className={cx('block h-2 rounded-full transition-all duration-300', i === index ? 'w-6 bg-strawberry' : 'w-2 bg-light-pink')} />
            </button>
          ))}
        </div>
        <button type="button" className="icon-btn hidden h-9 w-9 lg:inline-flex" aria-label="Next featured game" onClick={() => goTo((index + 1) % games.length)}>
          <ChevronRight size={18} aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}
