import { Link } from 'react-router';
import { EmptyState, ErrorState, Skeleton } from '../components/States';
import { ProgressRing, VelvetHero } from '../components/Velvet';
import { useApi } from '../hooks/useApi';
import { useDocumentTitle } from '../hooks/useDom';
import { usePlayer } from '../hooks/usePlayer';
import { ChallengeCard } from '../mobile/ChallengeCard';
import type { ChallengeData } from '../services/types';

export default function ChallengesPage() {
  useDocumentTitle('Challenges');
  const { player } = usePlayer();
  const { data, error, loading, reload } = useApi<{ challenges: ChallengeData[] }>('/api/challenges', { staleMs: 10_000 });
  const challenges = data?.challenges ?? [];
  const open = challenges.filter((c) => !c.completedAt);
  const done = challenges.filter((c) => c.completedAt);

  return (
    <div className="page-container flex flex-col gap-4 pt-4 lg:pt-8">
      <VelvetHero eyebrow="Just for fun" title="Challenges" titleId="ch-title" lede="Little goals for extra fun — just for the joy of it. No prizes, just bragging rights.">
        {challenges.length > 0 && (
          <div className="vt-summary">
            <ProgressRing value={done.length} max={challenges.length} size={58} stroke={6}>
              {done.length}/{challenges.length}
            </ProgressRing>
            <div className="min-w-0">
              <p className="font-display text-[19px] leading-tight font-semibold text-[#fff7ea]">
                {done.length === challenges.length ? 'All done — sweet!' : `${open.length} to go`}
              </p>
              <p className="text-[13px] text-[#fff0f5]/75">
                {done.length} of {challenges.length} {challenges.length === 1 ? 'challenge' : 'challenges'} completed
              </p>
            </div>
          </div>
        )}
      </VelvetHero>
      {!player && (
        <p className="card bg-blush p-3.5 text-[14px] text-muted-strong">
          <Link to="/profile" className="font-semibold text-strawberry-ink underline-offset-2 hover:underline">
            Add your player name
          </Link>{' '}
          to track your progress.
        </p>
      )}
      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : loading && !data ? (
        <div className="grid gap-3 md:grid-cols-2">
          <Skeleton className="h-36" />
          <Skeleton className="h-36" />
        </div>
      ) : challenges.length === 0 ? (
        <EmptyState icon="🎯" title="No challenges right now" message="New challenges appear here from time to time. Check back soon!" />
      ) : (
        <>
          {open.length > 0 && (
            <section aria-label="Active challenges" className="grid gap-3 md:grid-cols-2">
              {open.map((c) => (
                <ChallengeCard key={c.id} challenge={c} />
              ))}
            </section>
          )}
          {done.length > 0 && (
            <section aria-labelledby="done-heading">
              <h2 id="done-heading" className="section-title mb-3">
                Completed
              </h2>
              <div className="grid gap-3 md:grid-cols-2">
                {done.map((c) => (
                  <ChallengeCard key={c.id} challenge={c} />
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
