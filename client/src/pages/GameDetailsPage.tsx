import { PlayLink } from '../components/PlayLink';
import { Link, useParams } from 'react-router';
import { ArrowLeft, Hand, Keyboard, MousePointer2, Move, Play, RotateCcw, Smartphone, Trophy, Gamepad2 } from 'lucide-react';
import { ApiError } from '../services/api';
import { ResponsiveImage } from '../components/ResponsiveImage';
import { EmptyState, ErrorState, SectionHeader, Skeleton } from '../components/States';
import { useApi } from '../hooks/useApi';
import { useDocumentTitle } from '../hooks/useDom';
import { GameGrid } from '../mobile/GameCards';
import type { GameDetails, GameSummary, PersonalBestEntry } from '../services/types';
import { categoryLabel, formatDate, formatScore } from '../utils/format';

interface GameResponse {
  game: GameDetails;
  related: GameSummary[];
  personalBest: { score: number; achievedAt: string } | null;
  personalBests: PersonalBestEntry[];
}

export const CONTROL_INFO: Record<string, { label: string; icon: typeof Hand }> = {
  touch: { label: 'Touch', icon: Hand },
  tap: { label: 'Tap', icon: Hand },
  swipe: { label: 'Swipe', icon: Move },
  dpad: { label: 'On-screen buttons', icon: Gamepad2 },
  keyboard: { label: 'Keyboard', icon: Keyboard },
  pointer: { label: 'Mouse / pointer', icon: MousePointer2 },
};

export const ORIENTATION_LABEL = { any: 'Any orientation', portrait: 'Best in portrait', landscape: 'Best in landscape' } as const;

export default function GameDetailsPage() {
  const { slug = '' } = useParams();
  const { data, error, loading, reload } = useApi<GameResponse>(`/api/games/${encodeURIComponent(slug)}`);
  useDocumentTitle(data?.game.name);

  if (error && !data) {
    if (error instanceof ApiError && error.status === 404) {
      return (
        <div className="page-container py-8">
          <EmptyState
            icon="🎮"
            title="Game not found"
            message="This game may have been taken off the menu."
            action={
              <Link to="/games" className="btn btn-primary btn-lg">
                Browse games
              </Link>
            }
          />
        </div>
      );
    }
    return (
      <div className="page-container py-8">
        <ErrorState error={error} onRetry={reload} />
      </div>
    );
  }
  if (loading || !data) {
    return (
      <div className="page-container space-y-4 py-4">
        <Skeleton className="w-full" style={{ aspectRatio: '16 / 9' }} />
        <Skeleton className="h-7 w-2/3" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-5/6" />
      </div>
    );
  }

  const { game, related, personalBest, personalBests = [] } = data;
  return (
    <div>
      <div className="page-container pt-2 lg:pt-6">
        <Link to="/games" className="btn btn-ghost -ml-3 min-h-11 px-3 text-[14px]">
          <ArrowLeft size={18} aria-hidden="true" /> All games
        </Link>
      </div>
      <article className="page-container grid gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:gap-8">
        <ResponsiveImage image={game.thumbnail} alt={`${game.name} preview`} sizes="(min-width: 1024px) 640px, 100vw" aspect="16 / 10" priority className="rounded-[var(--cb-card-radius)]" />
        <div className="flex flex-col gap-4">
          <div>
            <span className="badge">{categoryLabel(game.category)}</span>
            <h1 className="page-title mt-2">{game.name}</h1>
            {(game.shortDescription || game.description) && <p className="mt-2 whitespace-pre-line text-muted-strong">{game.description || game.shortDescription}</p>}
          </div>

          {game.scoreVariants.length > 0 && personalBests.length > 0 && (
            <div className="card p-3.5" data-testid="personal-best">
              <p className="mb-2 flex items-center gap-2 text-[13px] text-muted">
                <Trophy size={16} className="text-gold" aria-hidden="true" /> Your personal bests
              </p>
              <ul className="grid grid-cols-3 gap-2">
                {game.scoreVariants.map((v) => {
                  const pb = personalBests.find((p) => p.variant === v.id);
                  return (
                    <li key={v.id} className="rounded-xl bg-blush px-2 py-2 text-center">
                      <span className="block text-[12px] font-semibold text-muted-strong">{v.label}</span>
                      <span className="block font-bold tabular-nums">{pb ? formatScore(pb.score, game.scoreFormat) : '—'}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {personalBest && !game.scoreVariants.length && (
            <p className="card flex items-center gap-3 p-3.5" data-testid="personal-best">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-soft-pink text-strawberry-ink" aria-hidden="true">
                <Trophy size={20} />
              </span>
              <span>
                <span className="block text-[13px] text-muted">Your personal best</span>
                <span className="font-bold">
                  {formatScore(personalBest.score, game.scoreFormat)} · {formatDate(personalBest.achievedAt)}
                </span>
              </span>
            </p>
          )}

          {/* Desktop/tablet inline CTA; phones get the sticky thumb-reach bar below. */}
          <PlayLink game={game} className="btn btn-primary btn-lg hidden w-full sm:inline-flex lg:w-auto lg:self-start">
            <Play size={18} fill="currentColor" aria-hidden="true" /> Play Now
          </PlayLink>

          <dl className="grid grid-cols-2 gap-2.5 text-[14px]">
            <div className="card p-3">
              <dt className="flex items-center gap-1.5 text-muted">
                {game.orientation === 'any' ? <RotateCcw size={15} aria-hidden="true" /> : <Smartphone size={15} aria-hidden="true" />}
                Orientation
              </dt>
              <dd className="mt-0.5 font-semibold">{ORIENTATION_LABEL[game.orientation]}</dd>
            </div>
            <div className="card p-3">
              <dt className="flex items-center gap-1.5 text-muted">
                <Trophy size={15} aria-hidden="true" /> Scores
              </dt>
              <dd className="mt-0.5 font-semibold">{game.scoreMode === 'none' ? 'Just for fun' : 'Leaderboard'}</dd>
            </div>
            <div className="card col-span-2 p-3">
              <dt className="text-muted">Controls</dt>
              <dd className="mt-1.5 flex flex-wrap gap-1.5">
                {game.controls.map((c) => {
                  const info = CONTROL_INFO[c];
                  if (!info) return null;
                  return (
                    <span key={c} className="badge bg-blush text-berry">
                      <info.icon size={13} aria-hidden="true" /> {info.label}
                    </span>
                  );
                })}
              </dd>
            </div>
          </dl>

          {game.instructions && (
            <section aria-labelledby="how-heading" className="card p-4">
              <h2 id="how-heading" className="font-sans text-[16px] font-bold">
                How to play
              </h2>
              <p className="mt-1 whitespace-pre-line text-[14px] text-muted-strong">{game.instructions}</p>
            </section>
          )}
          {game.scoreMode !== 'none' && (
            <Link to={`/leaderboard/${game.slug}`} className="btn btn-secondary self-start">
              <Trophy size={16} aria-hidden="true" /> View leaderboard
            </Link>
          )}
        </div>
      </article>

      {related.length > 0 && (
        <section className="page-container mt-[var(--cb-section-gap)]" aria-labelledby="related-heading">
          <SectionHeader id="related-heading" title="You might also like" />
          <GameGrid games={related} priorityCount={0} />
        </section>
      )}

      {/* Sticky within the page (not fixed) so it never covers the footer. */}
      <div
        className="sticky bottom-[calc(var(--cb-bottom-nav-height)+var(--cb-safe-bottom)+6px)] z-30 mt-6 border-t border-light-pink/70 bg-cream/95 px-4 py-2.5 backdrop-blur sm:hidden"
        style={{ paddingLeft: 'max(16px, var(--cb-safe-left))', paddingRight: 'max(16px, var(--cb-safe-right))' }}
      >
        <PlayLink game={game} className="btn btn-primary btn-lg w-full" data-testid="sticky-play">
          <Play size={18} fill="currentColor" aria-hidden="true" /> Play Now
        </PlayLink>
      </div>
    </div>
  );
}
