import { PlayLink } from '../components/PlayLink';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { Medal, Trophy } from 'lucide-react';
import { api } from '../services/api';
import { EmptyState, ErrorState, Skeleton } from '../components/States';
import { VelvetHero } from '../components/Velvet';
import { useApi } from '../hooks/useApi';
import { useDocumentTitle } from '../hooks/useDom';
import { usePlayer } from '../hooks/usePlayer';
import { LeaderboardRow, Podium } from '../mobile/LeaderboardRow';
import type { GameSummary, LeaderboardData, LeaderboardRowData, Period } from '../services/types';
import { formatScore, imageSrc } from '../utils/format';

const PERIODS: { value: Period; label: string }[] = [
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'all', label: 'All-Time' },
];

export default function LeaderboardPage() {
  useDocumentTitle('Leaderboard');
  const { slug } = useParams();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const period = (PERIODS.find((p) => p.value === params.get('period'))?.value ?? 'weekly') as Period;
  const levelParam = params.get('level');
  const { data: list, error: listError, reload: reloadList } = useApi<{ games: GameSummary[] }>('/api/games');
  const scored = (list?.games ?? []).filter((g) => g.scoreMode !== 'none');
  const activeSlug = slug ?? scored[0]?.slug;
  const active = scored.find((g) => g.slug === activeSlug);

  const firstSlug = scored[0]?.slug;
  useEffect(() => {
    if (!slug && firstSlug) navigate(`/leaderboard/${firstSlug}?period=${period}`, { replace: true });
  }, [slug, firstSlug, navigate, period]);

  const periodTabs = (
    <div className="vt-seg" role="tablist" aria-label="Time period">
      {PERIODS.map((p) => (
        <button
          key={p.value}
          type="button"
          role="tab"
          aria-selected={period === p.value}
          onClick={() => setParams({ period: p.value, ...(levelParam ? { level: levelParam } : {}) }, { replace: true })}
        >
          {p.label}
        </button>
      ))}
    </div>
  );

  return (
    <div className="page-container flex flex-col gap-4 pt-4 lg:pt-8">
      <VelvetHero
        eyebrow="Hall of fame"
        title="Leaderboard"
        titleId="lb-title"
        lede="Friendly competition, one game at a time. Beat the player just above you!"
      >
        {listError && !list ? null : !list ? (
          <Skeleton className="h-12 w-full opacity-20" />
        ) : scored.length > 0 ? (
          <>
            <nav className="vt-scroll" aria-label="Choose a game">
              {scored.map((g) => (
                <Link
                  key={g.slug}
                  to={`/leaderboard/${g.slug}?period=${period}`}
                  replace
                  className="vt-game-chip"
                  aria-current={g.slug === activeSlug ? 'page' : undefined}
                >
                  {g.thumbnail ? <img src={imageSrc(g.thumbnail, 240)} alt="" width={38} height={38} loading="lazy" /> : <span className="vt-chip-thumb" />}
                  {g.name}
                </Link>
              ))}
            </nav>
            {periodTabs}
          </>
        ) : null}
      </VelvetHero>

      {listError && !list ? (
        <ErrorState error={listError} onRetry={reloadList} />
      ) : !list ? null : scored.length === 0 ? (
        <EmptyState icon="🏆" title="No leaderboards yet" message="Leaderboards appear once games with scores are available." />
      ) : (
        <>
          {active && active.scoreVariants.length > 0 && (
            <div className="scroll-row" role="group" aria-label="Level">
              {active.scoreVariants.map((v, i) => {
                const selected = (levelParam ?? active.scoreVariants[0]!.id) === v.id || (!active.scoreVariants.some((x) => x.id === levelParam) && i === 0);
                return (
                  <button
                    key={v.id}
                    type="button"
                    className="chip"
                    aria-pressed={selected}
                    onClick={() => setParams({ period, level: v.id }, { replace: true })}
                  >
                    {v.label}
                  </button>
                );
              })}
            </div>
          )}
          {active && (
            <Board
              key={`${active.slug}-${period}-${levelParam ?? ''}`}
              game={active}
              period={period}
              variant={active.scoreVariants.some((v) => v.id === levelParam) ? levelParam : (active.scoreVariants[0]?.id ?? null)}
            />
          )}
        </>
      )}
    </div>
  );
}

function Board({ game, period, variant }: { game: GameSummary; period: Period; variant: string | null }) {
  const { player } = usePlayer();
  const url = `/api/leaderboard/${game.slug}?period=${period}${variant ? `&variant=${encodeURIComponent(variant)}` : ''}`;
  const variantLabel = game.scoreVariants.find((v) => v.id === variant)?.label;
  const { data, error, loading, reload } = useApi<LeaderboardData>(url, { staleMs: 10_000 });
  const [extra, setExtra] = useState<LeaderboardRowData[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    setExtra([]);
    setPage(1);
    setHasMore(!!data?.hasMore);
  }, [data]);

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const next = await api.get<LeaderboardData>(`${url}&page=${page + 1}`);
      setExtra((e) => [...e, ...next.rows]);
      setPage(next.page);
      setHasMore(next.hasMore);
    } finally {
      setLoadingMore(false);
    }
  };

  if (error && !data) return <ErrorState error={error} onRetry={reload} />;
  if (loading || !data) {
    return (
      <div className="card space-y-3 p-4" aria-busy="true">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-10 w-full" />
        ))}
      </div>
    );
  }
  const rows = [...data.rows, ...extra];
  const meVisible = rows.some((r) => r.isMe);
  return (
    <div className="flex flex-col gap-3">
      {rows.length > 0 && <Podium rows={rows.slice(0, 3)} scoreFormat={game.scoreFormat} />}
      {data.me && !meVisible && (
        <p className="vt-me text-[14px]">
          <Medal size={20} className="flex-none text-[#f4cf7a]" aria-hidden="true" />
          <span className="flex-1">
            Your rank: <strong>#{data.me.rank}</strong>
          </span>
          <strong className="text-[16px] tabular-nums">{formatScore(data.me.score, game.scoreFormat)}</strong>
        </p>
      )}
      <section className="card overflow-hidden" aria-label={`${game.name} ${variantLabel ? `${variantLabel} ` : ''}${period} leaderboard`}>
        <div className="flex items-center justify-between border-b border-soft-pink px-3 py-2.5 text-[12px] font-semibold tracking-wide text-muted-strong uppercase phone:px-4">
          <span>Rank · Player</span>
          <span>{game.scoreLabel}</span>
        </div>
        {rows.length ? (
          <ol className="divide-y divide-soft-pink">
            {rows.map((row, i) => (
              <LeaderboardRow key={`${row.rank}-${row.nickname}`} row={row} scoreFormat={game.scoreFormat} index={i < 20 ? i : undefined} />
            ))}
          </ol>
        ) : (
          <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
            <Trophy size={28} className="text-strawberry" aria-hidden="true" />
            <p className="font-semibold">No scores yet for this period</p>
            <p className="text-[14px] text-muted">{player ? 'Play now and claim the top spot!' : 'Add your name and be the first on the board.'}</p>
            <PlayLink game={game} className="btn btn-primary mt-1">
              Play {game.name}
            </PlayLink>
          </div>
        )}
      </section>
      {hasMore && (
        <button type="button" className="btn btn-secondary btn-lg" onClick={loadMore} disabled={loadingMore}>
          {loadingMore ? 'Loading…' : 'Show more players'}
        </button>
      )}
      <p className="text-center text-[12px] text-muted">Scores are reported by the game and checked for plausibility.</p>
    </div>
  );
}
