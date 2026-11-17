import { useState } from 'react';
import { Eye, EyeOff, Trash2 } from 'lucide-react';
import { Avatar } from '../../components/Avatar';
import { ConfirmDialog } from '../../components/ResponsiveModal';
import { EmptyState, ErrorState, Skeleton } from '../../components/States';
import { invalidate, useApi } from '../../hooks/useApi';
import { api } from '../../services/api';
import { formatDateTime, formatScore } from '../../utils/format';
import { AdminPage, Notice, Pager, StatusPill, useAction } from './adminKit';
import type { AdminGame } from './AdminGames';

interface ScoreRow {
  id: string;
  value: number;
  verification: 'casual' | 'server';
  variant: string | null;
  hidden: boolean;
  createdAt: string;
  player: { nickname: string; avatar: string } | null;
  game: { name: string; slug: string; scoreFormat: 'number' | 'time-ms' } | null;
}

export default function AdminScores() {
  const [game, setGame] = useState('');
  const [page, setPage] = useState(1);
  const { data: games } = useApi<{ games: AdminGame[] }>('/api/admin/games', { staleMs: 30_000 });
  const url = `/api/admin/scores?page=${page}${game ? `&game=${game}` : ''}`;
  const { data, error, loading, reload } = useApi<{ scores: ScoreRow[]; total: number; page: number; pageSize: number }>(url, { staleMs: 0 });
  const action = useAction();
  const [remove, setRemove] = useState<ScoreRow | null>(null);

  const refresh = () => {
    invalidate('/api/leaderboard', '/api/home');
    reload();
  };

  return (
    <AdminPage title="Scores" description="Hide suspicious scores from leaderboards or delete them. Casual scores are game-reported and plausibility-checked, not verified.">
      <div>
        <label htmlFor="score-game" className="label">
          Game
        </label>
        <select
          id="score-game"
          className="field"
          value={game}
          onChange={(e) => {
            setGame(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All games</option>
          {games?.games.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
      </div>
      <Notice tone="error">{action.error}</Notice>
      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : loading && !data ? (
        <Skeleton className="h-48" />
      ) : !data?.scores.length ? (
        <EmptyState icon="🏆" title="No scores yet" />
      ) : (
        <ul className="flex flex-col gap-2">
          {data.scores.map((s) => (
            <li key={s.id} className="card flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <Avatar avatar={s.player?.avatar} size="md" />
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2">
                    <strong className="tabular-nums">{formatScore(s.value, s.game?.scoreFormat)}</strong>
                    <span className="truncate text-muted-strong">{s.player?.nickname ?? 'Deleted player'}</span>
                    {s.variant && <StatusPill tone="pink">{s.variant}</StatusPill>}
                    {s.hidden && <StatusPill tone="amber">Hidden</StatusPill>}
                    <StatusPill tone={s.verification === 'server' ? 'green' : 'grey'}>{s.verification === 'server' ? 'Server-verified' : 'Casual'}</StatusPill>
                  </p>
                  <p className="text-[13px] text-muted">
                    {s.game?.name ?? 'Deleted game'} · {formatDateTime(s.createdAt)}
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:flex">
                <button
                  type="button"
                  className="btn btn-secondary px-3"
                  disabled={action.busy}
                  onClick={() =>
                    action.run(async () => {
                      await api.patch(`/api/admin/scores/${s.id}`, { hidden: !s.hidden });
                      refresh();
                    })
                  }
                >
                  {s.hidden ? <Eye size={16} aria-hidden="true" /> : <EyeOff size={16} aria-hidden="true" />} {s.hidden ? 'Show' : 'Hide'}
                </button>
                <button type="button" className="btn btn-secondary px-3 text-[#b42318]" onClick={() => setRemove(s)}>
                  <Trash2 size={16} aria-hidden="true" /> Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {data && <Pager page={data.page} total={data.total} pageSize={data.pageSize} onPage={setPage} />}
      <ConfirmDialog
        open={!!remove}
        title="Delete this score?"
        message="The score is permanently removed from leaderboards and personal bests."
        confirmLabel="Delete score"
        danger
        busy={action.busy}
        onClose={() => setRemove(null)}
        onConfirm={() =>
          action.run(async () => {
            await api.delete(`/api/admin/scores/${remove!.id}`);
            setRemove(null);
            refresh();
          })
        }
      />
    </AdminPage>
  );
}
