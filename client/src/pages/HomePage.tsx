import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { ArrowRight, Coffee, Heart, MapPin, Pencil, Trophy, Utensils } from 'lucide-react';
import { Avatar } from '../components/Avatar';
import { CupcakeIllustration, InstagramIcon } from '../components/Brand';
import { ResponsiveImage } from '../components/ResponsiveImage';
import cafeImg1 from '../assets/cafe-item-1.jpg';
import cafeImg2 from '../assets/cafe-item-2.jpg';
import cafeImg3 from '../assets/cafe-item-3.jpg';
import { EmptyState, ErrorState, GameGridSkeleton, Skeleton } from '../components/States';
import { celebrate } from '../games/celebrate';
import { useApi } from '../hooks/useApi';
import { usePlayer } from '../hooks/usePlayer';
import { ChallengeCard } from '../mobile/ChallengeCard';
import { GameGrid, MiniGameCard } from '../mobile/GameCards';
import { LeaderboardRow } from '../mobile/LeaderboardRow';
import { PlayerNameForm } from '../mobile/PlayerForm';
import { SpotlightCarousel } from '../mobile/SpotlightCarousel';
import { HeroSlides } from '../components/HeroSlides';
import { CafeScatter, MenuDivider, SteamingCup, type Doodle } from '../components/CafeDecor';
import { CafeLockNotice } from '../components/CafeLock';
import { DESKTOP_QUERY, useMediaQuery } from '../hooks/useDom';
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
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const { player } = usePlayer();
  // Desktop hero slides: featured / most-played first, topped up with the newest games.
  const heroGames = [...spotlight, ...(data?.games ?? []).filter((g) => !spotlight.some((s) => s.id === g.id))].slice(0, 5);

  return (
    <div className="home-page flex flex-col gap-[var(--cb-section-gap)]">
      {/* Hero: phones/tablets get the heading + strawberry cupcake; desktop gets the premium game slides.
          The name card overlaps the hero on desktop. */}
      <div className="page-container relative grid grid-cols-1">
        {isDesktop ? (
          <HeroSlides
            games={heroGames}
            heading={data?.hero.heading}
            subheading={data?.hero.subheading}
            playsToday={data?.stats?.playsToday ?? 0}
            greetingText={player ? `${greeting()}, ${player.nickname}!` : null}
          />
        ) : (
          <Hero heading={data?.hero.heading} subheading={data?.hero.subheading} playsToday={data?.stats?.playsToday ?? 0} />
        )}
        <div className="relative z-10 -mt-3 lg:mx-auto lg:-mt-10 lg:w-[min(100%,620px)]">
          <PlayerSection />
        </div>
        <CafeLockNotice className="mt-3 lg:mx-auto lg:w-[min(100%,620px)]" />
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
            {/* Desktop shows these games in the hero slides instead. */}
            {spotlight.length > 0 && (
              <div className="lg:hidden">
                <SpotlightCarousel games={spotlight} />
              </div>
            )}
            <div className="lg:col-span-2">
              <MenuDivider kind="chef" className="mb-4" />
              <div className="mb-4 flex items-end justify-between gap-3">
                <div>
                  <p className="premium-eyebrow inline-flex items-center gap-1.5">
                    <Coffee size={13} aria-hidden="true" /> Play inside the cafe
                  </p>
                  <h2 id="games-heading" className="section-title mt-0.5">Our Games</h2>
                </div>
                <Link to="/games" viewTransition className="section-link">
                  View All <ArrowRight size={16} aria-hidden="true" />
                </Link>
              </div>
              <CategoryPicks games={data.games} />
              <GameGrid games={gridGames} priorityCount={0} className="is-shelf" />
            </div>
          </div>
        ) : null}
      </section>

      {data && <MenuDivider kind="coffee" className="page-container -mb-2" />}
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
              <div className="vt-board flex-1"><div className="vt-board-inner">
                <p className="vt-board-band">
                  <Trophy size={14} aria-hidden="true" />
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
              </div></div>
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

/** Line-drawn treats behind the phone hero. */
const HERO_TREATS: Doodle[] = [
  { kind: 'croissant', top: '6%', left: '50%', size: 22, rotate: -18, tone: 'gold' },
  { kind: 'donut', top: '70%', left: '58%', size: 20, rotate: 12, tone: 'pink' },
  { kind: 'cherry', top: '4%', left: '86%', size: 16, rotate: 10, tone: 'berry' },
  { kind: 'cookie', top: '82%', left: '90%', size: 18, rotate: -8, tone: 'gold' },
];

function Hero({ heading, subheading, playsToday }: { heading?: string; subheading?: string; playsToday: number }) {
  const { player } = usePlayer();
  return (
    <section
      className="relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 overflow-x-clip pt-2 pb-4 lg:min-h-[320px] lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:pt-4 lg:pb-16"
      aria-labelledby="hero-heading"
    >
      <CafeScatter items={HERO_TREATS} />
      <div className="relative z-10 min-w-0">
        {player && (
          <p className="anim-rise mb-1.5 inline-flex max-w-full items-center gap-1.5 rounded-full bg-white/70 py-1 pr-3 pl-1 text-[13px] font-semibold text-berry shadow-sm ring-1 ring-white lg:text-[15px]">
            <Avatar avatar={player.avatar} size="xs" />
            <span className="truncate">
              {greeting()}, {player.nickname}!
            </span>
          </p>
        )}
        <h1
          id="hero-heading"
          className="anim-rise text-[clamp(1.75rem,8.4vw,2.35rem)] leading-[1.05] font-semibold sm:text-5xl lg:text-[64px]"
          style={{ '--i': 1 } as React.CSSProperties}
        >
          {heading || 'Welcome to Creamy Bites!'}
        </h1>
        <p className="anim-rise mt-2 max-w-md text-[14px] text-berry phone:text-[15px] lg:mt-4 lg:text-[20px]" style={{ '--i': 2 } as React.CSSProperties}>
          {subheading || 'Grab a snack, pick a game and have some fun!'}
        </p>
        {playsToday > 0 && (
          <p
            className="anim-rise mt-2.5 inline-flex items-center gap-2 rounded-full bg-white/75 px-3 py-1 text-[12.5px] font-semibold text-muted-strong shadow-sm lg:mt-4 lg:text-[14px]"
            style={{ '--i': 3 } as React.CSSProperties}
          >
            <span className="live-dot" aria-hidden="true" />
            {nf.format(playsToday)} {playsToday === 1 ? 'game' : 'games'} played today
          </p>
        )}
      </div>
      <div
        className="pointer-events-none relative -mr-2 w-[clamp(118px,36vw,170px)] sm:w-[220px] lg:mr-6 lg:w-full lg:max-w-[340px] lg:justify-self-end xl:max-w-[380px]"
        aria-hidden="true"
      >
        <span className="absolute inset-[8%] rounded-full bg-white/60 blur-2xl" />
        <HeroSprinkles />
        <CupcakeIllustration className="anim-float relative h-auto w-full" />
        <SteamingCup className="absolute -bottom-1 -left-3 sm:left-0" size={30} />
      </div>
    </section>
  );
}

/** Drifting hearts and twinkling sparkles around the hero cupcake (decorative). */
function HeroSprinkles() {
  const hearts = [
    { left: '6%', bottom: '18%', d: '0s', dx: '-14px', size: 12 },
    { left: '82%', bottom: '30%', d: '2.2s', dx: '12px', size: 10 },
    { left: '50%', bottom: '8%', d: '4.1s', dx: '-6px', size: 14 },
  ];
  const sparkles = [
    { left: '8%', top: '10%', d: '0.4s' },
    { left: '88%', top: '6%', d: '1.3s' },
    { left: '94%', top: '58%', d: '2.1s' },
  ];
  return (
    <>
      {hearts.map((h, i) => (
        <svg
          key={`h${i}`}
          className="anim-drift absolute opacity-0"
          style={{ left: h.left, bottom: h.bottom, width: h.size, height: h.size, '--d': h.d, '--dx': h.dx } as React.CSSProperties}
          viewBox="0 0 24 24"
        >
          <path d="M12 21s-8-5.2-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 5.8-8 11-8 11z" fill="#E75480" opacity="0.75" />
        </svg>
      ))}
      {sparkles.map((sp, i) => (
        <svg key={`s${i}`} className="anim-twinkle absolute" style={{ left: sp.left, top: sp.top, width: 14, height: 14, '--d': sp.d } as React.CSSProperties} viewBox="0 0 24 24">
          <path d="M12 2l2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2z" fill="#C9A45C" />
        </svg>
      ))}
    </>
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
      <section ref={cardRef} className={`vt-pass ${justJoined ? 'anim-pop' : ''}`} aria-label="Your player">
        <span className={`vt-member-avatar vt-pass-avatar ${justJoined ? 'anim-pop' : ''}`}>
          <Avatar avatar={player.avatar} size="lg" className="ring-0 shadow-none" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="vt-pass-label">{justJoined ? 'Welcome to the cafe 🎉' : 'Playing as'}</p>
          <p className="vt-pass-name">{player.nickname}</p>
          <p className="vt-pass-sub">Ready for a sweet high score?</p>
        </div>
        <Link to="/profile" viewTransition className="vt-glass-btn flex-none p-0" aria-label="Change your name or avatar">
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
          className="vt-cat-chip anim-rise"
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
