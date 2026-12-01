import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { ArrowRight, ChevronLeft, ChevronRight, Gamepad2, Pause, Play, Sparkles, Trophy } from 'lucide-react';
import { CupcakeIllustration } from './Brand';
import { PlayLink } from './PlayLink';
import { ResponsiveImage } from './ResponsiveImage';
import type { GameSummary } from '../services/types';
import { categoryLabel, cx } from '../utils/format';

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
      className="hero-slides relative isolate overflow-hidden rounded-[32px] text-[#fff6ef] shadow-[0_30px_70px_-34px_rgb(43_23_32/0.75)]"
      aria-labelledby="hero-heading"
    >
      {/* Backdrop: deep berry with soft strawberry + gold light. */}
      <div className="absolute inset-0 -z-20 bg-[#2b1720]" aria-hidden="true" />
      <div
        className="absolute inset-0 -z-10 opacity-90"
        aria-hidden="true"
        style={{
          background:
            'radial-gradient(900px 520px at 88% 10%, rgb(231 84 128 / 0.42), transparent 60%), radial-gradient(700px 480px at 8% 100%, rgb(201 164 92 / 0.28), transparent 62%), linear-gradient(135deg, #3b1d2a 0%, #2b1720 55%, #23121a 100%)',
        }}
      />
      {/* The current game's art, blurred, tints the whole panel. */}
      {current?.thumbnail && (
        <div key={current.id} className="hero-slides-ambient absolute inset-0 -z-10" aria-hidden="true">
          <ResponsiveImage image={current.thumbnail} alt="" sizes="240px" className="h-full w-full scale-125 opacity-[0.16] blur-3xl" aspect="auto" />
        </div>
      )}
      <div className="absolute inset-0 -z-10 bg-gradient-to-r from-[#24121b]/80 via-[#2b1720]/40 to-transparent" aria-hidden="true" />
      <div className="pointer-events-none absolute inset-0 -z-10 opacity-[0.06] [background-image:radial-gradient(#fff_1px,transparent_1px)] [background-size:22px_22px]" aria-hidden="true" />

      <div className="grid min-h-[480px] grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] items-center gap-10 px-12 pt-12 pb-20 xl:gap-14 xl:px-14 xl:pt-14 xl:pb-24">
        {/* Left: welcome copy */}
        <div className="relative z-10 min-w-0">
          <p className="anim-rise inline-flex items-center gap-2 rounded-full border border-[#e6c986]/35 bg-white/5 px-3.5 py-1.5 text-[12px] font-bold tracking-[0.16em] text-[#f0dca8] uppercase backdrop-blur">
            <Sparkles size={14} aria-hidden="true" /> {greetingText || 'Play inside the cafe'}
          </p>
          <h1
            id="hero-heading"
            className="anim-rise mt-5 font-display text-[clamp(2.9rem,4.6vw,4.4rem)] leading-[1.02] font-semibold tracking-tight"
            style={{ '--i': 1 } as React.CSSProperties}
          >
            {heading || (
              <>
                Welcome to{' '}
                <span className="bg-gradient-to-r from-[#ffb3c9] via-[#f58aab] to-[#e6c986] bg-clip-text text-transparent">Creamy Bites!</span>
              </>
            )}
          </h1>
          <p className="anim-rise mt-4 max-w-[30rem] text-[18px] leading-relaxed text-white/75" style={{ '--i': 2 } as React.CSSProperties}>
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
              className="inline-flex min-h-[52px] items-center gap-2 rounded-full border border-white/20 px-6 text-[15px] font-semibold text-white/90 transition hover:border-[#e6c986]/70 hover:bg-white/5"
            >
              All games <ArrowRight size={17} aria-hidden="true" />
            </Link>
          </div>

          <ul className="anim-rise mt-8 flex flex-wrap gap-x-6 gap-y-2 text-[14px] text-white/70" style={{ '--i': 4 } as React.CSSProperties}>
            {playsToday > 0 && (
              <li className="flex items-center gap-2">
                <span className="live-dot" aria-hidden="true" />
                <strong className="font-semibold text-white">{nf.format(playsToday)}</strong> played today
              </li>
            )}
            <li className="flex items-center gap-2">
              <Gamepad2 size={16} className="text-[#e6c986]" aria-hidden="true" /> Free to play
            </li>
            <li className="flex items-center gap-2">
              <Trophy size={16} className="text-[#e6c986]" aria-hidden="true" /> Weekly leaderboards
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
          <div className="absolute -inset-6 -z-10 rounded-[40px] bg-[#e75480]/25 blur-3xl" aria-hidden="true" />
          {slides.length === 0 ? (
            <div className="flex aspect-[4/3] flex-col items-center justify-center gap-4 rounded-[28px] border border-white/10 bg-white/5 p-10 text-center backdrop-blur">
              <CupcakeIllustration className="anim-float w-48" />
              <p className="font-display text-2xl font-semibold">Fresh games are baking</p>
              <p className="text-white/65">New games appear here as soon as they're published.</p>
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
                      <div className="absolute inset-0 bg-gradient-to-t from-[#1d0f15] via-[#1d0f15]/35 to-transparent" aria-hidden="true" />
                      <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-4 p-7">
                        <div className="min-w-0">
                          <div className="mb-2 flex flex-wrap items-center gap-2">
                            <span className="rounded-full bg-white/15 px-3 py-1 text-[12px] font-bold tracking-wide uppercase backdrop-blur">
                              {categoryLabel(g.category)}
                            </span>
                            {g.isNew && (
                              <span className="rounded-full bg-gradient-to-b from-[#f3c34d] to-[#e8a92c] px-3 py-1 text-[12px] font-bold text-[#4a2a10]">New</span>
                            )}
                            {g.playCount > 0 && <span className="text-[12px] font-semibold text-white/70">{nf.format(g.playCount)} plays</span>}
                          </div>
                          <h2 className="truncate font-display text-[34px] leading-tight font-semibold drop-shadow">{g.name}</h2>
                          {g.shortDescription && <p className="mt-1 line-clamp-1 max-w-md text-[15px] text-white/80">{g.shortDescription}</p>}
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
                            active ? 'bg-white/15 ring-1 ring-[#e6c986]/70' : 'bg-white/5 opacity-70 hover:bg-white/10 hover:opacity-100',
                          )}
                        >
                          <ResponsiveImage image={g.thumbnail} alt="" sizes="120px" aspect="4 / 3" className="w-full rounded-xl" />
                          <span className="absolute inset-x-2 bottom-1 h-[3px] overflow-hidden rounded-full bg-white/10" aria-hidden="true">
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
                    className="flex h-11 w-11 flex-none items-center justify-center rounded-full border border-white/20 text-white/85 transition hover:bg-white/10"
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
