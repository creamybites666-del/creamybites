import { Link } from 'react-router';
import { PlayLink } from '../components/PlayLink';
import { Flame, Gamepad2, Play, Smartphone, Sparkles } from 'lucide-react';
import { ResponsiveImage } from '../components/ResponsiveImage';
import type { GameSummary } from '../services/types';
import { categoryLabel, cx } from '../utils/format';

const GRID_SIZES = '(min-width: 1024px) 260px, (min-width: 600px) 30vw, 44vw';
const plays = new Intl.NumberFormat('en-IN', { notation: 'compact' });

/** Small status ribbon: NEW (published in the last 14 days) or Popular (top plays). */
export function GameBadge({ game, popular }: { game: GameSummary; popular?: boolean }) {
  if (game.isNew) {
    return (
      <span className="badge anim-pop absolute top-3.5 left-3.5 z-[1] bg-gradient-to-b from-[#f3c34d] to-[#e8a92c] text-[#4a2a10] shadow-sm">
        <Sparkles size={12} aria-hidden="true" /> New
      </span>
    );
  }
  if (popular) {
    return (
      <span className="badge anim-pop absolute top-3.5 left-3.5 z-[1] bg-white/95 shadow-sm">
        <Flame size={12} aria-hidden="true" /> Popular
      </span>
    );
  }
  return null;
}

/** Two-up mobile card (centered, as in the brand reference). The Play button goes straight to the game. */
export function MobileGameCard({ game, priority = false, index = 0, popular = false }: { game: GameSummary; priority?: boolean; index?: number; popular?: boolean }) {
  return (
    <article
      className="card lift zoom-img anim-rise relative flex min-w-0 flex-col items-center p-2 text-center phone:p-2.5"
      style={{ '--i': Math.min(index, 8) } as React.CSSProperties}
      data-testid="game-card"
    >
      <div className="relative w-full overflow-hidden rounded-[14px]">
        <ResponsiveImage image={game.thumbnail} alt="" sizes={GRID_SIZES} priority={priority} className="w-full" />
      </div>
      <GameBadge game={game} popular={popular} />
      <div className="flex w-full flex-1 flex-col items-center gap-0.5 px-1 pt-2">
        <h3 className="w-full font-sans text-[15px] leading-snug font-bold break-words phone:text-base">
          <Link
            to={`/games/${game.slug}`}
            viewTransition
            className="after:absolute after:inset-0 after:rounded-[var(--cb-card-radius)] after:content-[''] focus-visible:outline-none"
          >
            {game.name}
          </Link>
        </h3>
        <p className="line-clamp-2 w-full text-[12.5px] leading-snug text-muted">{game.shortDescription || categoryLabel(game.category)}</p>
        {game.playCount > 0 && (
          <p className="mt-0.5 flex items-center gap-1 text-[11.5px] font-semibold text-muted-strong">
            <Gamepad2 size={12} aria-hidden="true" /> {plays.format(game.playCount)} plays
          </p>
        )}
        <div className="mt-auto w-full pt-2">
          <PlayLink game={game} className="btn btn-primary relative z-10 min-h-10 w-full px-2 text-[14px]" aria-label={`Play ${game.name} now`}>
            Play Now
          </PlayLink>
        </div>
      </div>
      {game.mobileSupport === 'desktop-only' && (
        <span className="badge absolute top-3.5 right-3.5 bg-white/95">
          <Smartphone size={12} aria-hidden="true" /> Best on desktop
        </span>
      )}
    </article>
  );
}

/** Compact square tile used in the desktop "Our Games" panel. */
export function GameTile({ game, index = 0 }: { game: GameSummary; index?: number }) {
  return (
    <Link
      to={`/games/${game.slug}`}
      viewTransition
      className="lift zoom-img anim-rise group flex min-w-0 flex-col items-center gap-1.5 rounded-2xl bg-white p-2 text-center shadow-card"
      style={{ '--i': index } as React.CSSProperties}
    >
      <div className="relative w-full overflow-hidden rounded-xl">
        <ResponsiveImage image={game.thumbnail} alt="" sizes="120px" aspect="1 / 1" className="w-full" />
        {game.isNew && <span className="absolute top-1 left-1 rounded-full bg-[#f3c34d] px-1.5 text-[10px] font-bold text-[#4a2a10]">NEW</span>}
      </div>
      <span className="w-full truncate text-[13px] font-semibold">{game.name}</span>
    </Link>
  );
}

/** Horizontal featured card: image left, details right — on every screen size. */
export function MobileFeaturedGame({ game, priority = true, className }: { game: GameSummary; priority?: boolean; className?: string }) {
  return (
    <article
      className={cx(
        'card-pink shine relative grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] items-stretch gap-3 p-2.5 phone:p-3 sm:grid-cols-[minmax(0,240px)_minmax(0,1fr)] sm:gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]',
        className,
      )}
      aria-labelledby={`featured-${game.slug}`}
    >
      <div className="zoom-img overflow-hidden rounded-[14px]">
        {/* keep `sizes` in sync with server/src/services/htmlShell.ts (LCP preload) */}
        <ResponsiveImage image={game.thumbnail} alt="" sizes="(min-width: 1024px) 260px, (min-width: 640px) 240px, 42vw" aspect="1 / 1" priority={priority} className="h-full w-full" />
      </div>
      <div className="flex min-w-0 flex-col justify-center gap-1.5 py-1 pr-1">
        <span className="badge self-start bg-gradient-to-b from-[#e2577f] to-[#c93a69] text-white">
          <Gamepad2 size={13} aria-hidden="true" /> Featured Game
        </span>
        <h3 id={`featured-${game.slug}`} className="text-[22px] leading-tight font-semibold break-words phone:text-2xl lg:text-[28px]">
          <Link to={`/games/${game.slug}`} viewTransition className="hover:text-strawberry-ink">
            {game.name}
          </Link>
        </h3>
        {game.shortDescription && <p className="line-clamp-3 text-[13.5px] leading-snug text-muted-strong lg:text-[15px]">{game.shortDescription}</p>}
        <PlayLink game={game} className="btn btn-primary group/play mt-1.5 self-start px-5 text-[14px]">
          <Play size={15} fill="currentColor" className="transition-transform group-hover/play:scale-125" aria-hidden="true" /> Play Now
        </PlayLink>
      </div>
    </article>
  );
}

/** Ids of the most-played games (shown with a "Popular" badge). */
export function popularIds(games: GameSummary[], count = 2) {
  return new Set(
    [...games]
      .filter((g) => g.playCount > 0)
      .sort((a, b) => b.playCount - a.playCount)
      .slice(0, count)
      .map((g) => g.id),
  );
}

export function GameGrid({ games, priorityCount = 2 }: { games: GameSummary[]; priorityCount?: number }) {
  const popular = popularIds(games);
  return (
    <div className="game-grid">
      {games.map((g, i) => (
        <MobileGameCard key={g.id} game={g} index={i} priority={i < priorityCount} popular={popular.has(g.id)} />
      ))}
    </div>
  );
}

/** Compact card for "recently played" / "continue playing" rows — goes straight to the game. */
export function MiniGameCard({ game, index = 0 }: { game: GameSummary; index?: number }) {
  return (
    <PlayLink
      game={game}
      className="card lift anim-rise group relative flex w-36 flex-none snap-start flex-col overflow-hidden p-2"
      style={{ '--i': index } as React.CSSProperties}
      aria-label={`Continue playing ${game.name}`}
    >
      <div className="relative overflow-hidden rounded-xl">
        <ResponsiveImage image={game.thumbnail} alt="" sizes="144px" className="w-full" />
        <span className="absolute right-1.5 bottom-1.5 flex h-8 w-8 items-center justify-center rounded-full bg-white/95 text-strawberry-ink shadow transition-transform group-hover:scale-110" aria-hidden="true">
          <Play size={14} fill="currentColor" />
        </span>
      </div>
      <span className="truncate px-1 pt-1.5 text-[14px] font-semibold">{game.name}</span>
    </PlayLink>
  );
}
