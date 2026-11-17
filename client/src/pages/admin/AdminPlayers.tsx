import { useState } from 'react';
import { EyeOff, Eye, Pencil, Search, Trash2 } from 'lucide-react';
import { Avatar } from '../../components/Avatar';
import { ConfirmDialog, ResponsiveModal } from '../../components/ResponsiveModal';
import { EmptyState, ErrorState, Skeleton } from '../../components/States';
import { invalidate, useApi } from '../../hooks/useApi';
import { api } from '../../services/api';
import { relativeTime } from '../../utils/format';
import { AdminPage, Field, Notice, Pager, StatusPill, useAction } from './adminKit';

interface PlayerRow {
  id: string;
  nickname: string;
  avatar: string;
  hidden: boolean;
  createdAt: string;
  lastActiveAt: string;
  sessions: number;
}

export default function AdminPlayers() {
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const url = `/api/admin/players?page=${page}${query ? `&q=${encodeURIComponent(query)}` : ''}`;
  const { data, error, loading, reload } = useApi<{ players: PlayerRow[]; total: number; page: number; pageSize: number }>(url, { staleMs: 0 });
  const action = useAction();
  const [rename, setRename] = useState<PlayerRow | null>(null);
  const [newName, setNewName] = useState('');
  const [remove, setRemove] = useState<PlayerRow | null>(null);

  const patch = (p: PlayerRow, body: Record<string, unknown>) =>
    action.run(async () => {
      await api.patch(`/api/admin/players/${p.id}`, body);
      invalidate('/api/leaderboard', '/api/home');
      reload();
    });

  return (
    <AdminPage title="Players" description="Guest players (nickname + avatar only). Hide players from leaderboards, rename inappropriate names, or remove data.">
      <form
        role="search"
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          setQuery(q.trim());
        }}
      >
        <label htmlFor="player-q" className="sr-only">
          Search nicknames
        </label>
        <input id="player-q" type="search" className="field" placeholder="Search nicknames" value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="submit" className="btn btn-primary flex-none px-4" aria-label="Search">
          <Search size={18} aria-hidden="true" />
        </button>
      </form>
      <Notice tone="error">{action.error}</Notice>
      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : loading && !data ? (
        <Skeleton className="h-48" />
      ) : !data?.players.length ? (
        <EmptyState icon="🧁" title="No players found" />
      ) : (
        <ul className="flex flex-col gap-2">
          {data.players.map((p) => (
            <li key={p.id} className="card flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <Avatar avatar={p.avatar} size="md" />
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 font-bold">
                    <span className="truncate">{p.nickname}</span>
                    {p.hidden && <StatusPill tone="amber">Hidden from leaderboards</StatusPill>}
                  </p>
                  <p className="text-[13px] text-muted">
                    {p.sessions} games · active {relativeTime(p.lastActiveAt)}
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2 sm:flex">
                <button
                  type="button"
                  className="btn btn-secondary px-3"
                  onClick={() => {
                    setRename(p);
                    setNewName(p.nickname);
                  }}
                >
                  <Pencil size={16} aria-hidden="true" /> Rename
                </button>
                <button type="button" className="btn btn-secondary px-3" onClick={() => patch(p, { hidden: !p.hidden })} disabled={action.busy}>
                  {p.hidden ? <Eye size={16} aria-hidden="true" /> : <EyeOff size={16} aria-hidden="true" />} {p.hidden ? 'Show' : 'Hide'}
                </button>
                <button type="button" className="btn btn-secondary px-3 text-[#b42318]" onClick={() => setRemove(p)}>
                  <Trash2 size={16} aria-hidden="true" /> Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {data && <Pager page={data.page} total={data.total} pageSize={data.pageSize} onPage={setPage} />}

      <ResponsiveModal
        open={!!rename}
        onClose={() => setRename(null)}
        title="Rename player"
        footer={
          <>
            <button type="button" className="btn btn-secondary btn-lg" onClick={() => setRename(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary btn-lg"
              disabled={action.busy}
              onClick={async () => {
                await patch(rename!, { nickname: newName });
                setRename(null);
              }}
            >
              Save name
            </button>
          </>
        }
      >
        <Field label="Nickname" hint="2–20 characters.">
          {(a) => <input {...a} className="field" value={newName} maxLength={20} onChange={(e) => setNewName(e.target.value)} />}
        </Field>
        <div className="mt-2">
          <Notice tone="error">{action.error}</Notice>
        </div>
      </ResponsiveModal>

      <ConfirmDialog
        open={!!remove}
        title={`Delete ${remove?.nickname}?`}
        message="Removes this player's profile, scores, sessions and challenge progress permanently."
        confirmLabel="Delete player"
        danger
        busy={action.busy}
        onClose={() => setRemove(null)}
        onConfirm={() =>
          action.run(async () => {
            await api.delete(`/api/admin/players/${remove!.id}`);
            setRemove(null);
            invalidate('/api/leaderboard', '/api/home');
            reload();
          })
        }
      />
    </AdminPage>
  );
}
