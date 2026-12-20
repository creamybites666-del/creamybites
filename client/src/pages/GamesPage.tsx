import { useDeferredValue, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router';
import { CircleHelp, Crown, Gamepad2, Play, Search, Sparkles, Trophy, Wifi, X } from 'lucide-react';
import { PlayLink } from '../components/PlayLink';
import { ResponsiveImage } from '../components/ResponsiveImage';
import { EmptyState, ErrorState, GameGridSkeleton } from '../components/States';
import { useApi } from '../hooks/useApi';
import { revealOnFocus, useDocumentTitle } from '../hooks/useDom';
import { usePlayAccess } from '../hooks/usePlayAccess';
import { usePlayer } from '../hooks/usePlayer';
import { useSiteConfig } from '../hooks/useSiteConfig';
import { MiniGameCard, popularIds } from '../mobile/GameCards';
import type { GameSummary, ProfileData } from '../services/types';
import { categoryLabel, cx } from '../utils/format';
import './games/lounge.css';

const plays = new Intl.NumberFormat('en-IN', { notation: 'compact' });
const SPRINKLES = [
  { top: '8%', left: '12%', background: '#ffd76f', rotate: '25deg' },
  { top: '18%', left: '86%', background: '#ff9fbf', rotate: '-30deg' },
  { top: '78%', left: '6%', background: '#9fe3ff', rotate: '60deg' },
  { top: '88%', left: '74%', background: '#fff3c4', rotate: '-12deg' },
  { top: '46%', left: '96%', background: '#ffd76f', rotate: '80deg' },
];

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
  const popular = useMemo(() => popularIds(all), [all]);

  const featured = all.find((g) => g.featured) ?? all[0];
  const browsing = !category && !deferredQ;
  const update = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  return (
    <div className="lounge page-container flex flex-col gap-6 pt-4 lg:gap-8 lg:pt-8">
      <h1 className="sr-only">Games</h1>
      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : loading && !data ? (
        <>
          <div className="lg-stage min-h-[340px]" aria-hidden="true" />
          <GameGridSkeleton count={6} />
        </>
      ) : all.length === 0 ? (
        <EmptyState icon="🎮" title="Our games are getting ready. Stay tuned!" message="New games are being baked fresh — check back soon." />
      ) : (
        <>
          {featured && <Stage game={featured} total={all.length} />}

          <div className="lg-controls">
            <form role="search" onSubmit={(e) => e.preventDefault()} className="lg-search">
              <label htmlFor="game-search" className="sr-only">
                Search games
              </label>
              <Search size={18} className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-muted" aria-hidden="true" />
              <input
                id="game-search"
                type="search"
                enterKeyHint="search"
                autoComplete="off"
                placeholder="Search the arcade"
                className="field pr-11 pl-11"
                value={q}
                onChange={(e) => update('q', e.target.value)}
                onFocus={(e) => revealOnFocus(e.currentTarget)}
              />
              {q && (
                <button type="button" className="icon-btn absolute top-1/2 right-1 -translate-y-1/2" aria-label="Clear search" onClick={() => update('q', '')}>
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

          {browsing && profile && profile.recentlyPlayed.length > 0 && (
            <section aria-labelledby="recent-heading">
              <div className="lg-heading">
                <h2 id="recent-heading">
                  Pick up <em>where you left off</em>
                </h2>
              </div>
              <div className="lg-rail -mx-[var(--cb-page-padding)] px-[var(--cb-page-padding)]">
                {profile.recentlyPlayed.map((g, i) => (
                  <MiniGameCard key={g.id} game={g} index={i} />
                ))}
              </div>
            </section>
          )}

          <section aria-labelledby="library-heading">
            <div className="lg-heading">
              <h2 id="library-heading">
                {category ? categoryLabel(category) : deferredQ ? 'Results' : <>The <em>collection</em></>}
              </h2>
              <span className="lg-count">
                {filtered.length} {filtered.length === 1 ? 'game' : 'games'}
              </span>
            </div>
            <div aria-live="polite">
              {filtered.length ? (
                <div className="lg-tickets">
                  {filtered.map((g, i) => (
                    <Ticket key={g.id} game={g} number={all.indexOf(g) + 1} index={i} priority={i < 2} popular={popular.has(g.id)} />
                  ))}
                </div>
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

/** The velvet stage: tonight's featured game, gilded artwork and the café Wi-Fi status. */
function Stage({ game, total }: { game: GameSummary; total: number }) {
  return (
    <section className="lg-stage" aria-labelledby="stage-title">
      <div className="lg-bulbs" aria-hidden="true">
        {Array.from({ length: 18 }, (_, i) => (
          <i key={i} style={{ '--b': i } as React.CSSProperties} />
        ))}
      </div>
      <div className="lg-stage-grid">
        <div className="min-w-0 pt-3">
          <span className="lg-eyebrow">Café Arcade · Now playing</span>
          <h2 id="stage-title" className={cx('lg-title', game.name.length > 18 && 'is-long')}>
            <Link to={`/games/${game.slug}`} viewTransition>
              {game.name}
            </Link>
          </h2>
          {game.shortDescription && <p className="lg-lede">{game.shortDescription}</p>}
          <div className="lg-meta">
            <span>
              <Gamepad2 size={14} aria-hidden="true" /> {categoryLabel(game.category)}
            </span>
            {game.scoreMode !== 'none' && (
              <span>
                <Trophy size={14} aria-hidden="true" /> Weekly leaderboard
              </span>
            )}
            {game.playCount > 0 && (
              <span>
                <Sparkles size={14} aria-hidden="true" /> {plays.format(game.playCount)} plays
              </span>
            )}
            <span>
              <Crown size={14} aria-hidden="true" /> {total} {total === 1 ? 'game' : 'games'} in the lounge
            </span>
          </div>
          <div className="lg-actions">
            <PlayLink game={game} className="lg-play" aria-label={`Play ${game.name} now`}>
              <Play size={18} fill="currentColor" aria-hidden="true" /> Play now
            </PlayLink>
            <Link to={`/games/${game.slug}`} viewTransition className="lg-ghost">
              <CircleHelp size={17} aria-hidden="true" /> How to play
            </Link>
          </div>
          <WifiStatus />
        </div>
        <div className="lg-art" aria-hidden="true">
          {SPRINKLES.map((s, i) => (
            <span key={i} className="lg-sprinkle" style={{ top: s.top, left: s.left, background: s.background, rotate: s.rotate, '--s': i } as React.CSSProperties} />
          ))}
          <div className="lg-frame">
            <ResponsiveImage image={game.thumbnail} alt="" sizes="(min-width: 1024px) 380px, (min-width: 760px) 36vw, 80vw" aspect="1 / 1" priority />
            {game.isNew && (
              <span className="lg-frame-tag">
                <Sparkles size={13} /> Fresh from the oven
              </span>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

/** Live café Wi-Fi state: games only unlock on the café network. */
function WifiStatus() {
  const { data } = usePlayAccess();
  if (!data?.cafeOnly) return null;
  if (data.allowed) {
    return (
      <p className="lg-wifi is-open" role="status">
        <span className="lg-dot" aria-hidden="true" />
        <Wifi size={15} aria-hidden="true" /> You're on the café Wi-Fi
        <small>— every game is unlocked.</small>
      </p>
    );
  }
  return (
    <p className="lg-wifi is-locked" role="status">
      <span className="lg-dot" aria-hidden="true" />
      <Wifi size={15} aria-hidden="true" /> Games unlock on the café Wi-Fi
      <small>
        — join {data.wifiName ? <strong>{data.wifiName}</strong> : 'our Wi-Fi'} to play.
      </small>
    </p>
  );
}

/** Ticket-stub game card: gilded edge, numbered artwork and a coin-style Play button. */
function Ticket({ game, number, index, priority, popular }: { game: GameSummary; number: number; index: number; priority: boolean; popular: boolean }) {
  const tilt = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType !== 'mouse' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    e.currentTarget.style.setProperty('--ry', `${(x * 7).toFixed(2)}deg`);
    e.currentTarget.style.setProperty('--rx', `${(-y * 7).toFixed(2)}deg`);
  };
  const reset = (e: React.PointerEvent<HTMLElement>) => {
    e.currentTarget.style.removeProperty('--rx');
    e.currentTarget.style.removeProperty('--ry');
  };
  return (
    <article className="lg-ticket anim-rise" style={{ '--i': Math.min(index, 8) } as React.CSSProperties} onPointerMove={tilt} onPointerLeave={reset} data-testid="game-card">
      <div className="lg-ticket-inner">
        <div className="lg-ticket-art">
          <ResponsiveImage image={game.thumbnail} alt="" sizes="(min-width: 1100px) 260px, (min-width: 720px) 30vw, 46vw" priority={priority} className="w-full" />
          <span className="lg-no" aria-hidden="true">
            No. {String(number).padStart(2, '0')}
          </span>
          {game.isNew ? (
            <span className="lg-flag is-new">
              <Sparkles size={11} aria-hidden="true" /> New
            </span>
          ) : popular ? (
            <span className="lg-flag is-hot">Popular</span>
          ) : null}
        </div>
        <div className="lg-ticket-body">
          <span className="lg-cat">{categoryLabel(game.category)}</span>
          <h3>
            <Link to={`/games/${game.slug}`} viewTransition>
              {game.name}
            </Link>
          </h3>
          {game.shortDescription && <p>{game.shortDescription}</p>}
        </div>
        <div className="lg-stub">
          <span className="lg-plays">{game.playCount > 0 ? `${plays.format(game.playCount)} plays` : game.mobileSupport === 'desktop-only' ? 'Best on desktop' : 'Free in the café'}</span>
          <PlayLink game={game} className="lg-coin" aria-label={`Play ${game.name} now`}>
            <span aria-hidden="true">
              <Play size={13} fill="currentColor" />
            </span>
            Play
          </PlayLink>
        </div>
      </div>
    </article>
  );
}
