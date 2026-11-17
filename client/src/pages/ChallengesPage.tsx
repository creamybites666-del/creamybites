import { EmptyState, ErrorState, Skeleton } from '../components/States';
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
      <header>
        <h1 className="page-title">Challenges</h1>
        <p className="mt-1 text-muted">Little goals for extra fun — just for the joy of it.</p>
      </header>
      {!player && (
        <p className="card bg-blush p-3.5 text-[14px] text-muted-strong">Add your player name on the home page to track your progress.</p>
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
