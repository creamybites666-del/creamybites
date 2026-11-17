import { Link } from 'react-router';
import { ChevronRight, Plus } from 'lucide-react';
import { ResponsiveImage } from '../../components/ResponsiveImage';
import { EmptyState, ErrorState, Skeleton } from '../../components/States';
import { useApi } from '../../hooks/useApi';
import type { ImageAsset } from '../../services/types';
import { categoryLabel } from '../../utils/format';
import { AdminPage, StatusPill } from './adminKit';

export interface AdminGame {
  id: string;
  slug: string;
  name: string;
  category: string;
  thumbnail: ImageAsset | null;
  published: boolean;
  featured: boolean;
  activePackage: string | null;
  packageCount: number;
  playCount: number;
  scoreMode: string;
}

export default function AdminGames() {
  const { data, error, loading, reload } = useApi<{ games: AdminGame[] }>('/api/admin/games', { staleMs: 0 });
  return (
    <AdminPage
      title="Games"
      description="Upload game packages, manage versions and publish to the library."
      actions={
        <Link to="/admin/games/new" className="btn btn-primary btn-lg w-full sm:w-auto">
          <Plus size={18} aria-hidden="true" /> New game
        </Link>
      }
    >
      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : loading && !data ? (
        <Skeleton className="h-40" />
      ) : !data?.games.length ? (
        <EmptyState
          icon="🎮"
          title="No games yet"
          message="Create a game entry, upload its ZIP package, then publish it."
          action={
            <Link to="/admin/games/new" className="btn btn-primary">
              Create the first game
            </Link>
          }
        />
      ) : (
        <ul className="flex flex-col gap-2.5">
          {data.games.map((g) => (
            <li key={g.id}>
              <Link to={`/admin/games/${g.id}`} className="card flex items-center gap-3 p-2.5 pr-3 hover:shadow-md">
                <ResponsiveImage image={g.thumbnail} alt="" sizes="96px" className="w-20 flex-none rounded-xl sm:w-24" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-bold">{g.name}</p>
                  <p className="truncate text-[13px] text-muted">
                    /{g.slug} · {categoryLabel(g.category)} · {g.playCount} plays
                  </p>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {g.published ? <StatusPill tone="green">Published</StatusPill> : <StatusPill tone="grey">Draft</StatusPill>}
                    {g.featured && <StatusPill tone="pink">Featured</StatusPill>}
                    {!g.activePackage && <StatusPill tone="amber">No live version</StatusPill>}
                  </div>
                </div>
                <ChevronRight size={20} className="flex-none text-muted" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </AdminPage>
  );
}
