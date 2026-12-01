import { useDeferredValue, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { Search, X } from 'lucide-react';
import { CafeLockNotice } from '../components/CafeLock';
import { EmptyState, ErrorState, GameGridSkeleton, SectionHeader } from '../components/States';
import { useApi } from '../hooks/useApi';
import { revealOnFocus, useDocumentTitle } from '../hooks/useDom';
import { usePlayer } from '../hooks/usePlayer';
import { useSiteConfig } from '../hooks/useSiteConfig';
import { GameGrid, MiniGameCard, MobileFeaturedGame } from '../mobile/GameCards';
import type { GameSummary, ProfileData } from '../services/types';
import { categoryLabel } from '../utils/format';

export default function GamesPage() {
  useDocumentTitle('Games');
  const [params, setParams] = useSearchParams();
  const category = params.get('category') ?? '';
  const q = params.get('q') ?? '';
  const deferredQ = useDeferredValue(q.trim());
  const { categories } = useSiteConfig();
  const { player } = usePlayer();

  // Load the whole published library once and filter on the device: instant search on slow networks.
  const { data, error, loading, reload } = useApi<{ games: GameSummary[] }>('/api/games');
  const { data: profile } = useApi<ProfileData>(player ? '/api/guest/me/profile' : null);

  const all = data?.games ?? [];
  const usedCategories = useMemo(() => {
    const present = new Set(all.map((g) => g.category));
    return (categories.length ? categories : [...present]).filter((c) => present.has(c));
  }, [all, categories]);

  const filtered = useMemo(() => {
    const needle = deferredQ.toLowerCase();
    return all.filter(
      (g) =>
        (!category || g.category === category) &&
        (!needle || g.name.toLowerCase().includes(needle) || g.shortDescription.toLowerCase().includes(needle)),
    );
  }, [all, category, deferredQ]);

  const featured = !category && !deferredQ ? all.find((g) => g.featured) : undefined;
  const update = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  return (
    <div className="page-container flex flex-col gap-5 pt-4 lg:pt-8">
      <header>
        <h1 className="page-title">Games</h1>
        <p className="mt-1 text-muted">Tap a game to play — no downloads, no sign-up.</p>
      </header>
      <CafeLockNotice />

      <div className="flex flex-col gap-3">
        <form role="search" onSubmit={(e) => e.preventDefault()} className="relative">
          <label htmlFor="game-search" className="sr-only">
            Search games
          </label>
          <Search size={18} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-muted" aria-hidden="true" />
          <input
            id="game-search"
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            placeholder="Search games"
            className="field pr-11 pl-10"
            value={q}
            onChange={(e) => update('q', e.target.value)}
            onFocus={(e) => revealOnFocus(e.currentTarget)}
          />
          {q && (
            <button type="button" className="icon-btn absolute top-1/2 right-0.5 -translate-y-1/2" aria-label="Clear search" onClick={() => update('q', '')}>
              <X size={18} aria-hidden="true" />
            </button>
          )}
        </form>
        {usedCategories.length > 1 && (
          <div className="scroll-row -mx-[var(--cb-page-padding)] px-[var(--cb-page-padding)]" role="group" aria-label="Filter by category">
            <button type="button" className="chip" aria-pressed={!category} onClick={() => update('category', '')}>
              All
            </button>
            {usedCategories.map((c) => (
              <button key={c} type="button" className="chip" aria-pressed={category === c} onClick={() => update('category', category === c ? '' : c)}>
                {categoryLabel(c)}
              </button>
            ))}
          </div>
        )}
      </div>

      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : loading && !data ? (
        <GameGridSkeleton count={6} />
      ) : all.length === 0 ? (
        <EmptyState icon="🎮" title="Our games are getting ready. Stay tuned!" message="New games are being baked fresh — check back soon." />
      ) : (
        <>
          {featured && <MobileFeaturedGame game={featured} />}

          {!category && !deferredQ && profile && profile.recentlyPlayed.length > 0 && (
            <section aria-labelledby="recent-heading">
              <SectionHeader id="recent-heading" title="Recently played" />
              <div className="scroll-row -mx-[var(--cb-page-padding)] gap-3 px-[var(--cb-page-padding)] pb-2">
                {profile.recentlyPlayed.map((g) => (
                  <MiniGameCard key={g.id} game={g} />
                ))}
              </div>
            </section>
          )}

          <section aria-labelledby="library-heading">
            <SectionHeader
              id="library-heading"
              title={category ? categoryLabel(category) : deferredQ ? 'Results' : 'All games'}
              subtitle={`${filtered.length} ${filtered.length === 1 ? 'game' : 'games'}`}
            />
            <div aria-live="polite">
              {filtered.length ? (
                <GameGrid games={filtered} priorityCount={featured ? 0 : 2} />
              ) : (
                <EmptyState
                  icon="🔍"
                  title="No games match"
                  message="Try another search or category."
                  action={
                    <button type="button" className="btn btn-secondary" onClick={() => setParams(new URLSearchParams(), { replace: true })}>
                      Clear filters
                    </button>
                  }
                />
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
