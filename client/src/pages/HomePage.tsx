import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { ArrowRight, ChevronLeft, ChevronRight, Heart, MapPin, Pencil, Play, Sparkles, Trophy, Utensils } from 'lucide-react';
import { Avatar } from '../components/Avatar';
import { InstagramIcon } from '../components/Brand';
import { ResponsiveImage } from '../components/ResponsiveImage';
import cafeImg1 from '../assets/cafe-item-1.jpg';
import cafeImg2 from '../assets/cafe-item-2.jpg';
import cafeImg3 from '../assets/cafe-item-3.jpg';
import { EmptyState, ErrorState, GameGridSkeleton, Skeleton } from '../components/States';
import { celebrate } from '../games/celebrate';
import { useApi } from '../hooks/useApi';
import { usePlayer } from '../hooks/usePlayer';
import { ChallengeCard } from '../mobile/ChallengeCard';
import { GameGrid, GameTile, MiniGameCard } from '../mobile/GameCards';
import { LeaderboardRow } from '../mobile/LeaderboardRow';
import { PlayerNameForm } from '../mobile/PlayerForm';
import { SpotlightCarousel } from '../mobile/SpotlightCarousel';
import type { Banner, GameSummary, HomeData } from '../services/types';
import { categoryLabel } from '../utils/format';

const CATEGORY_EMOJI: Record<string, string> = {
  arcade: '🕹️',
  puzzle: '🧩',
  memory: '🧠',
  racing: '🏁',
  strategy: '♟️',
  quiz: '❓',
  reflex: '⚡',
  creative: '🎨',
  music: '🎵',
  adventure: '🗺️',
  cooking: '🍳',
};

export default function HomePage() {
  const { data, error, loading, reload } = useApi<HomeData>('/api/home', { staleMs: 15_000 });
  const spotlight = data ? (data.spotlight?.length ? data.spotlight : data.featuredGame ? [data.featuredGame] : []) : [];
  const gridGames = (data?.games ?? []).slice(0, 6);

  return (
    <div className="home-page flex flex-col gap-[var(--cb-section-gap)]">
      <div className="page-container relative grid grid-cols-1">
        <Hero heading={data?.hero.heading} subheading={data?.hero.subheading} playsToday={data?.stats?.playsToday ?? 0} games={gridGames} />
      </div>

      <div className="page-container">
        <PlayerSection />
      </div>

      {data && data.continueGames?.length > 0 && <ContinuePlaying games={data.continueGames} />}

      <section className="page-container" aria-labelledby="games-heading">
        {error && !data ? (
          <ErrorState error={error} onRetry={reload} />
        ) : loading && !data ? (
          <>
            <Skeleton className="mb-5 h-44 w-full" />
            <GameGridSkeleton count={4} />
          </>
        ) : data && data.games.length === 0 ? (
          <>
            <h2 id="games-heading" className="sr-only">
              Our Games
            </h2>
            <EmptyState
              icon={<span className="anim-float inline-block">🎮</span>}
              title="Our games are getting ready. Stay tuned!"
              message="New games are being baked fresh — check back soon."
            />
          </>
        ) : data ? (
          <div className="grid grid-cols-1 gap-[var(--cb-section-gap)] lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] lg:gap-6">
            {spotlight.length > 0 && <SpotlightCarousel games={spotlight} />}
            <div className={spotlight.length ? '' : 'lg:col-span-2'}>
              <div className="mb-4 flex items-end justify-between gap-3">
                <div>
                  <p className="premium-eyebrow">Play inside the cafe</p>
                  <h2 id="games-heading" className="section-title mt-0.5">Our Games</h2>
                </div>
                <Link to="/games" viewTransition className="section-link">
                  View All <ArrowRight size={16} aria-hidden="true" />
                </Link>
              </div>
              <CategoryPicks games={data.games} />
              <div className="lg:hidden">
                <GameGrid games={gridGames} priorityCount={0} />
              </div>
              <div className="games-desktop-panel hidden lg:grid lg:grid-cols-3 lg:gap-3">
                {gridGames.map((g, i) => (
                  <GameTile key={g.id} game={g} index={i} />
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </section>

      {data && (
        <div className="page-container grid grid-cols-1 gap-[var(--cb-section-gap)] md:grid-cols-2 md:gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.05fr)]">
          {data.dailyChallenge && (
            <section aria-labelledby="challenge-heading" className="reveal flex flex-col">
              <div className="mb-3 flex items-end justify-between gap-3">
                <div>
                  <p className="premium-eyebrow">Today</p>
                  <h2 id="challenge-heading" className="section-title mt-0.5 flex items-center gap-2 whitespace-nowrap">
                    <Trophy size={20} className="anim-bob text-gold" aria-hidden="true" /> Daily Challenge
                  </h2>
                </div>
                <div className="flex items-center gap-2">
                  <div className="challenge-img-badge" aria-hidden="true">
                    <img src={cafeImg1} alt="" />
                    <img src={cafeImg2} alt="" />
                    <img src={cafeImg3} alt="" />
                  </div>
                  <Link to="/challenges" viewTransition className="section-link">All <ArrowRight size={16} aria-hidden="true" /></Link>
                </div>
              </div>
              <ChallengeCard challenge={data.dailyChallenge} compact />
            </section>
          )}
          {data.leaderboard && (
            <section aria-labelledby="leaders-heading" className="reveal flex flex-col">
              <div className="mb-3 flex items-end justify-between gap-3">
                <div>
                  <p className="premium-eyebrow">This week</p>
                  <h2 id="leaders-heading" className="section-title mt-0.5 whitespace-nowrap">Top Players</h2>
                </div>
                <Link to={`/leaderboard/${data.leaderboard.game.slug}`} viewTransition className="section-link text-[13px] whitespace-nowrap">
                  Full Board <ArrowRight size={15} aria-hidden="true" />
                </Link>
              </div>
              <div className="card flex-1 overflow-hidden">
                <p className="border-b border-soft-pink px-4 py-2 text-[12px] font-semibold text-muted-strong">
                  {data.leaderboard.game.name}
                  {data.leaderboard.variant
                    ? ` · ${data.leaderboard.game.scoreVariants.find((v) => v.id === data.leaderboard!.variant)?.label ?? ''}`
                    : ''}{' '}
                  · this week
                </p>
                {data.leaderboard.rows.length ? (
                  <ol className="divide-y divide-soft-pink">
                    {data.leaderboard.rows.slice(0, 3).map((row, i) => (
                      <LeaderboardRow key={row.rank} row={row} scoreFormat={data.leaderboard!.game.scoreFormat} showDate={false} index={i} />
                    ))}
                  </ol>
                ) : (
                  <div className="flex flex-col items-center gap-1 px-4 py-6 text-center">
                    <span className="anim-float text-3xl" aria-hidden="true">
                      🏆
                    </span>
                    <p className="text-[14px] text-muted">No scores yet this week — be the first!</p>
                  </div>
                )}
              </div>
            </section>
          )}
          <ExploreSection instagramUrl={data.instagramUrl} className="reveal md:col-span-2 lg:col-span-1" />
        </div>
      )}


      {data && data.banners.length > 0 && <Banners banners={data.banners} />}
      {!data && <ExploreSection className="page-container" />}
    </div>
  );
}

function greeting(now = new Date()) {
  const h = now.getHours();
  if (h < 5) return 'Up late';
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

const nf = new Intl.NumberFormat('en-IN');

function HeroGameSlider({ games }: { games: GameSummary[] }) {
  const [idx, setIdx] = useState(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const visible = games.slice(0, 6);

  const go = useCallback((i: number) => setIdx((i + visible.length) % visible.length), [visible.length]);

  useEffect(() => {
    if (visible.length < 2) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    timerRef.current = setInterval(() => setIdx((p) => (p + 1) % visible.length), 3200);
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [visible.length]);

  if (!visible.length) return null;

  const game = visible[idx]!;
  const isGif = (img: typeof game.thumbnail) => typeof img?.base === 'string' && img.base.toLowerCase().endsWith('.gif');

  return (
    <div className="hero-game-slider hidden md:flex flex-col items-center justify-center gap-4" aria-label="Featured games">
      <div className="relative w-full">
        <div className="hero-slider-glow" />
        <Link to={`/play/${game.slug}`} className="hero-game-card group relative block overflow-hidden">
          {isGif(game.thumbnail) ? (
            <img
              src={game.thumbnail!.base}
              alt={game.name}
              className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
              style={{ display: 'block' }}
            />
          ) : (
            <ResponsiveImage
              image={game.thumbnail}
              alt={game.name}
              sizes="520px"
              aspect="16 / 10"
              className="w-full transition-transform duration-700 group-hover:scale-105"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[rgb(84_43_58/0.78)] via-[rgb(84_43_58/0.1)] to-transparent" />
          <div className="absolute bottom-0 left-0 right-0 p-5">
            <p className="font-display text-[22px] font-semibold leading-tight text-white drop-shadow-md">{game.name}</p>
            {game.shortDescription && <p className="mt-1 line-clamp-1 text-[14px] text-white/80">{game.shortDescription}</p>}
            <span className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-white/20 px-4 py-1.5 text-[13px] font-semibold text-white backdrop-blur-sm border border-white/20">
              <Play size={13} fill="currentColor" /> Play Now
            </span>
          </div>
        </Link>
        {visible.length > 1 && (
          <>
            <button onClick={() => go(idx - 1)} className="hero-slider-arrow left-[-21px]" aria-label="Previous game"><ChevronLeft size={18} /></button>
            <button onClick={() => go(idx + 1)} className="hero-slider-arrow right-[-21px]" aria-label="Next game"><ChevronRight size={18} /></button>
          </>
        )}
      </div>
      {visible.length > 1 && (
        <div className="flex items-center gap-2.5">
          {visible.map((g, i) => (
            <button
              key={g.id}
              onClick={() => go(i)}
              className={`hero-thumb-btn ${i === idx ? 'hero-thumb-active' : ''}`}
              aria-label={g.name}
            >
              {isGif(g.thumbnail) ? (
                <img src={g.thumbnail!.base} alt="" className="h-full w-full object-cover" />
              ) : (
                <ResponsiveImage image={g.thumbnail} alt="" sizes="60px" aspect="1/1" className="h-full w-full object-cover" />
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Hero({ heading, subheading, playsToday, games }: { heading?: string; subheading?: string; playsToday: number; games: GameSummary[] }) {
  const { player } = usePlayer();
  return (
    <section className="hero-section" aria-labelledby="hero-heading">
      <span className="hero-mesh-1" aria-hidden="true" />
      <span className="hero-mesh-2" aria-hidden="true" />
      <span className="hero-mesh-3" aria-hidden="true" />

      <div className="hero-content">
        <div className="hero-text">
          {player ? (
            <p className="anim-rise hero-greeting" style={{ '--i': 0 } as React.CSSProperties}>
              <Avatar avatar={player.avatar} size="xs" />
              <span className="truncate">{greeting()}, <strong>{player.nickname}</strong>!</span>
            </p>
          ) : (
            <p className="anim-rise hero-eyebrow" style={{ '--i': 0 } as React.CSSProperties}>
              <Sparkles size={12} aria-hidden="true" /> 𝗖𝗮𝗸𝗲𝘀 | 𝗗𝗲𝘀𝘀𝗲𝗿𝘁𝘀 | 𝗖𝗼𝗼𝗸𝗶𝗲𝘀👩🏻‍🍳
            </p>
          )}
          <h1 id="hero-heading" className="anim-rise hero-h1" style={{ '--i': 1 } as React.CSSProperties}>
            {heading || (<>Welcome to{' '}<span className="hero-brand-word">Creamy Bites</span></>)}
          </h1>
          <p className="anim-rise hero-sub" style={{ '--i': 2 } as React.CSSProperties}>
            {subheading || 'Pick up a treat, choose a game, and play inside the cafe.'}
          </p>
          <div className="anim-rise hero-ctas" style={{ '--i': 3 } as React.CSSProperties}>
            <Link to="/games" viewTransition className="btn btn-primary btn-lg hero-cta-primary shine">
              <Play size={16} fill="currentColor" aria-hidden="true" /> Play Now
            </Link>
            <Link to="/menu" viewTransition className="hero-cta-ghost">
              Our Menu <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>
          <div className="anim-rise hero-stats" style={{ '--i': 4 } as React.CSSProperties}>
            {playsToday > 0 && (
              <span className="hero-stat"><span className="live-dot" aria-hidden="true" />{nf.format(playsToday)} played today</span>
            )}
            <span className="hero-stat">🎮 Free to play</span>
            <span className="hero-stat">🧁 Fresh treats daily</span>
          </div>
        </div>

        <div className="hero-mobile-art" aria-hidden="true">
          <HeroTreatsArt />
        </div>

        <div className="hero-visual">
          <HeroGameSlider games={games} />
          <div className="hero-desktop-treat-wrap" aria-hidden="true">
            <HeroTreatsArt />
          </div>
        </div>
      </div>
    </section>
  );
}

function HeroTreatsArt() {
  return (
    <svg className="hero-cupcake-art" viewBox="0 0 190 190" role="presentation" focusable="false">
      <ellipse cx="98" cy="163" rx="68" ry="11" fill="#f6cbd9" opacity=".62" />
      <path d="M58 94h81l-9 61H68z" fill="#dca77c" />
      <path d="m63 100 7 51m17-52 2 56m18-56-2 56m22-55-7 51" fill="none" stroke="#c98d61" strokeWidth="4" strokeLinecap="round" opacity=".72" />
      <path d="M47 94c-7-9-2-20 9-22-2-12 8-20 19-17 3-15 22-19 32-8 12-13 33-5 33 11 16 2 20 20 9 29-4 4-10 7-18 7H63c-7 0-12 0-16-3Z" fill="#f28eaa" />
      <path d="M54 79c9 7 20 9 34 9h45c9 0 16-2 22-7 2 9-4 17-15 18H64c-10 0-16-7-10-20Z" fill="#ffb2c6" />
      <path d="M81 63c7-10 23-11 32-3 5 5 6 11 1 17-6 9-21 12-31 7-8-4-9-14-2-21Z" fill="#ffd2df" />
      <path d="M100 48c-7-8-5-18 3-25 9 8 10 18 3 26l-3 3Z" fill="#e9425e" />
      <path d="M99 34c-5-10 1-17 9-19 3 9-1 16-9 19Z" fill="#4b9b68" />
      <circle cx="106" cy="47" r="2" fill="#ffe7aa" />
      <path d="M30 74c-7-8-3-16 4-22 8 7 10 16 4 23l-4 4Z" fill="#ec4964" />
      <path d="M33 57c-5-8 0-14 7-16 3 7 0 13-7 16Z" fill="#4b9b68" />
      <path className="hero-cupcake-heart" d="M158 57c0-5 7-6 9-1 3-5 10-3 9 2-1 5-9 10-9 10s-9-6-9-11Z" fill="#f27498" />
      <path className="hero-love-float hero-love-a" d="M14 94c0-3 4-4 6-1 2-3 6-2 6 1 0 4-6 8-6 8s-6-4-6-8Z" fill="#ed7c9c" />
      <path className="hero-love-float hero-love-b" d="M170 104c0-3 4-4 6-1 2-3 6-2 6 1 0 4-6 8-6 8s-6-4-6-8Z" fill="#f2a1b7" />
      <path className="hero-love-float hero-love-c" d="M61 48c0-2 3-3 4-1 2-2 5-1 5 1 0 3-4 6-4 6s-5-3-5-6Z" fill="#e8bb6b" />
      <g className="hero-brownie-float">
        <ellipse cx="38" cy="159" rx="23" ry="4" fill="#d8a8b8" opacity=".55" />
        <path d="M17 132h41l-4 23H21z" fill="#704139" />
        <path d="M17 132c3-6 8-5 11-2 4-7 11-7 15-2 5-6 12-4 15 1l-1 6H18z" fill="#4b2928" />
        <path d="M20 138h35l-1 5H20z" fill="#a76550" opacity=".85" />
        <circle cx="28" cy="133" r="1.4" fill="#ffd68f" />
        <circle cx="43" cy="132" r="1.2" fill="#f4b9c9" />
        <circle cx="35" cy="147" r="1.5" fill="#e1a172" />
      </g>
      <g className="hero-dessert-float">
        <ellipse cx="160" cy="161" rx="20" ry="4" fill="#d8a8b8" opacity=".55" />
        <path d="M143 137h35l-5 19h-25z" fill="#fff0f5" stroke="#e69bb1" strokeWidth="2" />
        <path d="m146 144 29 1-1 5h-27z" fill="#f6abc1" />
        <path d="M145 136c0-7 7-9 11-6 1-8 11-9 14-2 7-1 10 6 5 10h-26c-3 0-4-1-4-2Z" fill="#f5a2bb" />
        <path d="M153 128c3-5 10-6 14-2 3 3 2 7-1 9-4 4-12 3-15-1-2-2-1-4 2-6Z" fill="#ffe0e9" />
        <path d="M159 126c-5-5-2-10 3-13 5 5 5 10 1 14l-2 2Z" fill="#e9425e" />
        <path d="M158 116c-2-6 2-9 7-10 1 5-2 9-7 10Z" fill="#4b9b68" />
      </g>
      <path className="hero-cupcake-sparkle" d="m24 116 3 5 6 1-5 3-1 6-3-5-6-1 5-3 1-6Zm143-26 3 5 6 1-5 3-1 6-3-5-6-1 5-3 1-6Z" fill="#dbbb78" />
      <circle className="hero-cupcake-dot hero-cupcake-dot-a" cx="153" cy="122" r="2" fill="#e9b957" />
      <circle className="hero-cupcake-dot hero-cupcake-dot-b" cx="45" cy="39" r="2" fill="#f19ab4" />
    </svg>
  );
}

function PlayerSection() {
  const { player, loading } = usePlayer();
  const cardRef = useRef<HTMLElement>(null);
  const [justJoined, setJustJoined] = useState(false);
  useEffect(() => {
    if (!justJoined) return;
    const t = window.setTimeout(() => setJustJoined(false), 4000);
    return () => window.clearTimeout(t);
  }, [justJoined]);

  if (loading) return <Skeleton className="h-36 w-full rounded-[22px]" />;
  if (player) {
    return (
      <section ref={cardRef} className={`player-card-glass flex items-center gap-3 p-4 ${justJoined ? 'anim-pop' : ''}`} aria-label="Your player">
        <span className={justJoined ? 'anim-pop' : ''}>
          <Avatar avatar={player.avatar} size="lg" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-semibold uppercase tracking-wider text-muted">{justJoined ? 'Welcome to the cafe 🎉' : 'Playing as'}</p>
          <p className="truncate font-display text-xl font-semibold">{player.nickname}</p>
          <p className="text-[13px] text-muted-strong">Ready for a sweet high score?</p>
        </div>
        <Link to="/profile" viewTransition className="icon-btn border border-light-pink" aria-label="Change your name or avatar">
          <Pencil size={18} aria-hidden="true" />
        </Link>
      </section>
    );
  }
  return (
    <section ref={cardRef} className="anim-rise rounded-[22px] bg-white/75 p-4 shadow-card ring-1 ring-white backdrop-blur phone:p-5" style={{ '--i': 2 } as React.CSSProperties} aria-labelledby="player-heading">
      <h2 id="player-heading" className="mb-3 text-center font-sans text-[18px] font-bold">
        What's your name, player?
      </h2>
      <PlayerNameForm
        idPrefix="home"
        compact
        inline
        onSaved={() => {
          setJustJoined(true);
          celebrate(cardRef.current);
        }}
      />
    </section>
  );
}

function ContinuePlaying({ games }: { games: GameSummary[] }) {
  return (
    <section className="page-container -mb-2" aria-labelledby="continue-heading">
      <div className="mb-2.5 flex items-end justify-between gap-3">
        <h2 id="continue-heading" className="section-title">
          Continue playing
        </h2>
      </div>
      <div className="scroll-row -mx-[var(--cb-page-padding)] gap-3 px-[var(--cb-page-padding)] pb-2">
        {games.map((g, i) => (
          <MiniGameCard key={g.id} game={g} index={i} />
        ))}
      </div>
    </section>
  );
}

function CategoryPicks({ games }: { games: GameSummary[] }) {
  const counts = new Map<string, number>();
  for (const g of games) counts.set(g.category, (counts.get(g.category) ?? 0) + 1);
  const cats = [...counts.keys()];
  if (cats.length < 2) return null;
  return (
    <nav aria-label="Game categories" className="scroll-row -mx-[var(--cb-page-padding)] mb-3 px-[var(--cb-page-padding)] lg:mx-0 lg:px-0">
      {cats.map((c, i) => (
        <Link
          key={c}
          to={`/games?category=${c}`}
          viewTransition
          className="chip anim-rise anim-wiggle gap-1.5 bg-white/90 shadow-sm"
          style={{ '--i': i } as React.CSSProperties}
        >
          <span aria-hidden="true">{CATEGORY_EMOJI[c] ?? '🎮'}</span> {categoryLabel(c)}
        </Link>
      ))}
    </nav>
  );
}

function Banners({ banners }: { banners: Banner[] }) {
  return (
    <section className="page-container reveal" aria-label="From the cafe">
      <ul className="scroll-row -mx-[var(--cb-page-padding)] gap-3 px-[var(--cb-page-padding)] md:mx-0 md:grid md:grid-cols-2 md:px-0 lg:grid-cols-3">
        {banners.map((b) => {
          const body = (
            <>
              {b.image && <ResponsiveImage image={b.image} alt="" sizes="(min-width: 768px) 360px, 80vw" aspect="16 / 9" className="rounded-none" />}
              <div className="p-3.5">
                <p className="font-sans font-bold">{b.title}</p>
                {b.text && <p className="mt-0.5 text-[14px] text-muted">{b.text}</p>}
                {b.linkPath && b.linkLabel && <p className="mt-2 text-[14px] font-semibold text-strawberry-ink">{b.linkLabel} →</p>}
              </div>
            </>
          );
          return (
            <li key={b.id} className="w-[80%] max-w-[340px] flex-none snap-start md:w-auto md:max-w-none">
              {b.linkPath ? (
                <Link to={b.linkPath} viewTransition className="card lift block h-full overflow-hidden">
                  {body}
                </Link>
              ) : (
                <div className="card h-full overflow-hidden">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function ExploreSection({ instagramUrl, className }: { instagramUrl?: string; className?: string }) {
  const ig = instagramUrl || 'https://www.instagram.com/creamy_bites_s/';
  const cards = [
    { to: '/menu', title: 'Our Menu', text: 'Explore our delicious selection of treats and favourites.', action: 'Explore Menu', icon: Utensils },
    { to: '/about', title: 'Our Story', text: 'Get to know Creamy Bites and the story behind our brand.', action: 'Discover More', icon: Heart },
    { to: '/visit', title: 'Find Us', text: 'Find our cafe, check opening hours and get in touch.', action: 'Visit Us', icon: MapPin },
  ];
  const tile =
    'lift group flex h-full min-w-0 flex-col gap-1.5 rounded-2xl bg-white p-3 shadow-card phone:p-3.5 lg:flex-row lg:items-center lg:p-2.5 xl:flex-col xl:text-center';
  return (
    <section className={className} aria-labelledby="explore-heading">
      <div className="card-pink flex h-full flex-col p-3.5 phone:p-4">
        <div className="mb-3 text-center">
          <h2 id="explore-heading" className="section-title">
            A Little More to Explore <span className="anim-bob inline-block text-strawberry">♡</span>
          </h2>
          <p className="mt-0.5 text-[13.5px] text-muted-strong">Discover the sweeter side of Creamy Bites.</p>
        </div>
        <ul className="grid flex-1 grid-cols-2 gap-2.5 xl:grid-cols-4 xl:gap-2">
          {cards.map((c) => (
            <li key={c.to}>
              <Link to={c.to} viewTransition className={tile}>
                <ExploreBody icon={<c.icon size={22} aria-hidden="true" />} title={c.title} text={c.text} action={c.action} />
              </Link>
            </li>
          ))}
          <li>
            <a href={ig} target="_blank" rel="noopener noreferrer" className={tile}>
              <ExploreBody icon={<InstagramIcon size={22} />} title="Instagram" text="Follow our latest creations, updates and moments." action="Follow Us" external />
            </a>
          </li>
        </ul>
      </div>
    </section>
  );
}

function ExploreBody({ icon, title, text, action, external }: { icon: React.ReactNode; title: string; text: string; action: string; external?: boolean }) {
  return (
    <>
      <span className="flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-soft-pink text-strawberry-ink transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-6">
        {icon}
      </span>
      <span className="min-w-0 font-sans text-[15px] font-bold break-words lg:text-[13px] lg:font-semibold">{title}</span>
      {/* Descriptions + actions are shown on phones/tablets; desktop uses compact icon tiles. */}
      <span className="text-[12.5px] leading-snug text-muted lg:sr-only">{text}</span>
      <span className="mt-auto pt-1 text-[13px] font-semibold text-strawberry-ink lg:hidden">
        {action} {external ? '↗' : '→'}
      </span>
      {external && <span className="sr-only"> (opens Instagram in a new tab)</span>}
    </>
  );
}
