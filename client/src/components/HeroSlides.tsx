import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { ArrowRight, ChevronLeft, ChevronRight, Gamepad2, Pause, Play, Sparkles, Trophy } from 'lucide-react';
import { CupcakeIllustration } from './Brand';
import { PlayLink } from './PlayLink';
import { ResponsiveImage } from './ResponsiveImage';
import type { GameSummary } from '../services/types';
import { categoryLabel, cx } from '../utils/format';
import { Awning, CafeScatter, SteamingCup, type Doodle } from './CafeDecor';

/** Line-drawn treats around the welcome copy (decorative). */
const DESK_TREATS: Doodle[] = [
  { kind: 'croissant', top: '12%', left: '40%', size: 30, rotate: -16, tone: 'gold' },
  { kind: 'donut', top: '78%', left: '4%', size: 26, rotate: 14, tone: 'pink' },
  { kind: 'cake', top: '84%', left: '38%', size: 24, rotate: -6, tone: 'gold' },
  { kind: 'cherry', top: '16%', left: '3%', size: 20, rotate: 8, tone: 'berry' },
  { kind: 'cone', top: '48%', left: '44%', size: 22, rotate: 10, tone: 'pink' },
  { kind: 'cookie', top: '6%', left: '96%', size: 22, rotate: -10, tone: 'gold' },
];

const SLIDE_MS = 6500;
const nf = new Intl.NumberFormat('en-IN');

/**
 * Desktop-only premium hero: welcome copy on the left, a cinematic slide stage of featured games on
 * the right (cross-fade + slow zoom, thumbnail tabs with progress, arrows and a pause control).
 * Auto-advance pauses on hover / focus / hidden tab and is off for prefers-reduced-motion.
 */
export function HeroSlides({
  games,
  heading,
  subheading,
  playsToday,
  greetingText,
}: {
  games: GameSummary[];
  heading?: string;
  subheading?: string;
  playsToday: number;
  greetingText?: string | null;
}) {
  const slides = games.slice(0, 5);
  const [index, setIndex] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const many = slides.length > 1;
  const paused = hovered || userPaused || reducedMotion;
  const startRef = useRef(Date.now());

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReducedMotion(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  const go = useCallback(
    (i: number) => {
      if (!slides.length) return;
      setIndex(((i % slides.length) + slides.length) % slides.length);
      startRef.current = Date.now();
    },
    [slides.length],
  );

  useEffect(() => {
    if (index >= slides.length) setIndex(0);
  }, [index, slides.length]);

  useEffect(() => {
    if (!many || paused) return;
    const t = window.setTimeout(() => {
      if (!document.hidden) go(index + 1);
    }, SLIDE_MS);
    return () => window.clearTimeout(t);
  }, [index, many, paused, go]);

  const current = slides[index];

  return (
    <section
      className="hero-slides relative isolate overflow-hidden rounded-[32px] bg-white text-berry shadow-card ring-1 ring-light-pink/70"
      aria-labelledby="hero-heading"
    >
      <Awning className="absolute inset-x-0 top-0 z-20" />
      <CafeScatter items={DESK_TREATS} />
      <div className="relative grid min-h-[480px] grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] items-center gap-10 px-12 pt-14 pb-20 xl:gap-14 xl:px-14 xl:pt-16 xl:pb-24">
        {/* Left: welcome copy */}
        <div className="relative z-10 min-w-0">
          <div className="flex items-end gap-3">
            <p className="anim-rise inline-flex items-center gap-2 rounded-full border border-light-pink bg-blush px-3.5 py-1.5 text-[12px] font-bold tracking-[0.16em] text-strawberry-ink uppercase">
              <Sparkles size={14} aria-hidden="true" /> {greetingText || 'Play inside the cafe'}
            </p>
            <SteamingCup size={28} className="anim-rise -mb-0.5" />
          </div>
          <h1
            id="hero-heading"
            className="anim-rise mt-5 font-display text-[clamp(2.9rem,4.6vw,4.4rem)] leading-[1.02] font-semibold tracking-tight text-berry"
            style={{ '--i': 1 } as React.CSSProperties}
          >
            {heading || (
              <>
                Welcome to{' '}
                <span className="bg-gradient-to-r from-[#ffb3c9] via-[#f58aab] to-[#e6c986] bg-clip-text text-transparent">Creamy Bites!</span>
              </>
            )}
          </h1>
          <p className="anim-rise mt-4 max-w-[30rem] text-[18px] leading-relaxed text-muted-strong" style={{ '--i': 2 } as React.CSSProperties}>
            {subheading || 'Grab a snack, pick a game and have some fun!'}
          </p>

          <div className="anim-rise mt-8 flex flex-wrap items-center gap-3" style={{ '--i': 3 } as React.CSSProperties}>
            {current ? (
              <PlayLink game={current} className="btn btn-primary btn-lg shine min-h-[52px] px-7 text-[16px]">
                <Play size={18} fill="currentColor" aria-hidden="true" /> Play {current.name}
              </PlayLink>
            ) : (
              <Link to="/games" viewTransition className="btn btn-primary btn-lg min-h-[52px] px-7 text-[16px]">
                <Gamepad2 size={18} aria-hidden="true" /> Explore games
              </Link>
            )}
            <Link
              to="/games"
              viewTransition
              className="inline-flex min-h-[52px] items-center gap-2 rounded-full border border-light-pink px-6 text-[15px] font-semibold text-berry transition hover:border-strawberry/50 hover:bg-blush"
            >
              All games <ArrowRight size={17} aria-hidden="true" />
            </Link>
          </div>

          <ul className="anim-rise mt-8 flex flex-wrap gap-x-6 gap-y-2 text-[14px] text-muted-strong" style={{ '--i': 4 } as React.CSSProperties}>
            {playsToday > 0 && (
              <li className="flex items-center gap-2">
                <span className="live-dot" aria-hidden="true" />
                <strong className="font-semibold text-berry">{nf.format(playsToday)}</strong> played today
              </li>
            )}
            <li className="flex items-center gap-2">
              <Gamepad2 size={16} className="text-strawberry" aria-hidden="true" /> Free to play
            </li>
            <li className="flex items-center gap-2">
              <Trophy size={16} className="text-strawberry" aria-hidden="true" /> Weekly leaderboards
            </li>
          </ul>
        </div>

        {/* Right: slide stage */}
        <div
          className="relative min-w-0"
          role="region"
          aria-roledescription="carousel"
          aria-label="Featured games"
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          onFocusCapture={() => setHovered(true)}
          onBlurCapture={() => setHovered(false)}
        >
          <div className="absolute -inset-6 -z-10 rounded-[40px] bg-strawberry/10 blur-3xl" aria-hidden="true" />
          {slides.length === 0 ? (
            <div className="flex aspect-[4/3] flex-col items-center justify-center gap-4 rounded-[28px] border border-light-pink bg-blush p-10 text-center">
              <CupcakeIllustration className="anim-float w-48" />
              <p className="font-display text-2xl font-semibold text-berry">Fresh games are baking</p>
              <p className="text-muted-strong">New games appear here as soon as they're published.</p>
            </div>
          ) : (
            <>
              <div className="relative aspect-[4/3] overflow-hidden rounded-[28px] bg-[#1d0f15] ring-1 ring-white/15">
                {slides.map((g, i) => {
                  const active = i === index;
                  return (
                    <div
                      key={g.id}
                      className={cx(
                        'absolute inset-0 transition-[opacity,transform] duration-[900ms] ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none',
                        active ? 'z-10 scale-100 opacity-100' : 'z-0 scale-[1.04] opacity-0',
                      )}
                      role="group"
                      aria-roledescription="slide"
                      aria-label={`${i + 1} of ${slides.length}: ${g.name}`}
                      aria-hidden={!active}
                      inert={!active ? true : undefined}
                    >
                      <div className={cx('absolute inset-0', active && !reducedMotion && 'hero-slides-kenburns')}>
                        <ResponsiveImage
                          image={g.thumbnail}
                          alt=""
                          sizes="(min-width: 1280px) 640px, 52vw"
                          aspect="auto"
                          priority={i === 0}
                          className="h-full w-full"
                        />
                      </div>
                      <div className="absolute inset-x-0 bottom-0 h-[38%] bg-gradient-to-t from-[#2b0a19]/80 to-transparent" aria-hidden="true" />
                      <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-4 p-6">
                        <div className="min-w-0 text-white">
                          <h2 className="sr-only">{g.name}</h2>
                          <p className="text-[12px] font-bold tracking-[0.16em] text-[#ffe3a1] uppercase">
                            {categoryLabel(g.category)}
                            {g.playCount > 0 && <span className="font-semibold tracking-normal text-white/75 normal-case"> · {nf.format(g.playCount)} plays</span>}
                          </p>
                          {g.shortDescription && <p className="mt-1 line-clamp-1 max-w-md text-[15px] text-white/90 drop-shadow">{g.shortDescription}</p>}
                        </div>
                        <PlayLink
                          game={g}
                          className="flex h-16 w-16 flex-none items-center justify-center rounded-full bg-white text-strawberry-ink shadow-[0_12px_30px_-10px_rgb(0_0_0/0.6)] transition-transform hover:scale-110"
                          aria-label={`Play ${g.name}`}
                        >
                          <Play size={26} fill="currentColor" className="translate-x-0.5" aria-hidden="true" />
                        </PlayLink>
                      </div>
                    </div>
                  );
                })}

                {many && (
                  <>
                    <button
                      type="button"
                      onClick={() => go(index - 1)}
                      className="absolute top-1/2 left-4 z-20 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/30 text-white backdrop-blur transition hover:bg-black/50"
                      aria-label="Previous game"
                    >
                      <ChevronLeft size={22} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => go(index + 1)}
                      className="absolute top-1/2 right-4 z-20 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/30 text-white backdrop-blur transition hover:bg-black/50"
                      aria-label="Next game"
                    >
                      <ChevronRight size={22} aria-hidden="true" />
                    </button>
                  </>
                )}
              </div>

              {many && (
                <div className="mt-4 flex items-center gap-3">
                  <div className="grid min-w-0 flex-1 gap-2.5" style={{ gridTemplateColumns: `repeat(${slides.length}, minmax(0, 1fr))` }}>
                    {slides.map((g, i) => {
                      const active = i === index;
                      return (
                        <button
                          key={g.id}
                          type="button"
                          onClick={() => go(i)}
                          aria-label={`Show ${g.name}`}
                          aria-current={active ? 'true' : undefined}
                          title={g.name}
                          className={cx(
                            'group relative min-w-0 rounded-2xl p-1 pb-2.5 transition',
                            active ? 'bg-blush ring-1 ring-strawberry/40' : 'bg-white opacity-70 hover:bg-blush hover:opacity-100',
                          )}
                        >
                          <ResponsiveImage image={g.thumbnail} alt="" sizes="120px" aspect="4 / 3" className="w-full rounded-xl" />
                          <span className="absolute inset-x-2 bottom-1 h-[3px] overflow-hidden rounded-full bg-light-pink" aria-hidden="true">
                            {active && (
                              <span
                                key={`${index}-${paused}`}
                                className="hero-slides-progress block h-full rounded-full bg-gradient-to-r from-[#f58aab] to-[#e6c986]"
                                style={{ animationDuration: `${SLIDE_MS}ms`, animationPlayState: paused ? 'paused' : 'running' }}
                              />
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={() => setUserPaused((p) => !p)}
                    className="flex h-11 w-11 flex-none items-center justify-center rounded-full border border-light-pink text-muted-strong transition hover:bg-blush"
                    aria-label={userPaused ? 'Resume slideshow' : 'Pause slideshow'}
                    aria-pressed={userPaused}
                  >
                    {userPaused ? <Play size={16} fill="currentColor" aria-hidden="true" /> : <Pause size={16} aria-hidden="true" />}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
