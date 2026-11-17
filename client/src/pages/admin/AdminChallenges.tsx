import { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { ConfirmDialog, ResponsiveModal } from '../../components/ResponsiveModal';
import { EmptyState, ErrorState, Skeleton } from '../../components/States';
import { invalidate, useApi } from '../../hooks/useApi';
import { api } from '../../services/api';
import { formatDateTime } from '../../utils/format';
import { AdminPage, Field, Notice, StatusPill, Toggle, toDateInput, useAction } from './adminKit';
import type { AdminGame } from './AdminGames';

interface ChallengeRow {
  id: string;
  title: string;
  description: string;
  kind: 'play_sessions' | 'play_distinct_games' | 'reach_score' | 'complete_game';
  target: number;
  game: string | null;
  startsAt: string;
  endsAt: string;
  active: boolean;
  featured: boolean;
  sortOrder: number;
  players: number;
  completed: number;
}

const KINDS = {
  play_sessions: 'Play a number of games',
  play_distinct_games: 'Play different games',
  reach_score: 'Reach a score in a game',
  complete_game: 'Finish games',
} as const;

type Draft = Omit<ChallengeRow, 'id' | 'players' | 'completed'>;

function emptyDraft(): Draft {
  const start = new Date();
  start.setMinutes(0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { title: '', description: '', kind: 'play_sessions', target: 3, game: null, startsAt: start.toISOString(), endsAt: end.toISOString(), active: true, featured: false, sortOrder: 0 };
}

export default function AdminChallenges() {
  const { data, error, loading, reload } = useApi<{ challenges: ChallengeRow[] }>('/api/admin/challenges', { staleMs: 0 });
  const { data: games } = useApi<{ games: AdminGame[] }>('/api/admin/games', { staleMs: 30_000 });
  const [editing, setEditing] = useState<{ id: string | null; draft: Draft } | null>(null);
  const [remove, setRemove] = useState<ChallengeRow | null>(null);
  const action = useAction();
  const now = Date.now();

  const save = () =>
    action.run(async () => {
      const d = editing!.draft;
      const body = { ...d, startsAt: new Date(d.startsAt).toISOString(), endsAt: new Date(d.endsAt).toISOString(), game: d.game || null };
      if (editing!.id) await api.put(`/api/admin/challenges/${editing!.id}`, body);
      else await api.post('/api/admin/challenges', body);
      setEditing(null);
      invalidate('/api/challenges', '/api/home');
      reload();
    });

  const set = (patch: Partial<Draft>) => setEditing((e) => (e ? { ...e, draft: { ...e.draft, ...patch } } : e));
  const d = editing?.draft;

  return (
    <AdminPage
      title="Challenges"
      description="Personal goals for fun. Challenges never award prizes, points, coupons or rewards."
      actions={
        <button type="button" className="btn btn-primary btn-lg w-full sm:w-auto" onClick={() => setEditing({ id: null, draft: emptyDraft() })}>
          <Plus size={18} aria-hidden="true" /> New challenge
        </button>
      }
    >
      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : loading && !data ? (
        <Skeleton className="h-48" />
      ) : !data?.challenges.length ? (
        <EmptyState icon="🎯" title="No challenges yet" message="Create a daily challenge to give players a fun goal." />
      ) : (
        <ul className="flex flex-col gap-2">
          {data.challenges.map((c) => {
            const live = c.active && new Date(c.startsAt).getTime() <= now && new Date(c.endsAt).getTime() >= now;
            return (
              <li key={c.id} className="card flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-bold">
                    {c.title}
                    {live ? <StatusPill tone="green">Live</StatusPill> : <StatusPill tone="grey">{new Date(c.endsAt).getTime() < now ? 'Ended' : c.active ? 'Scheduled' : 'Off'}</StatusPill>}
                    {c.featured && <StatusPill tone="pink">Daily highlight</StatusPill>}
                  </p>
                  <p className="text-[13px] text-muted">
                    {KINDS[c.kind]} · target {c.target} · {formatDateTime(c.startsAt)} → {formatDateTime(c.endsAt)}
                  </p>
                  <p className="text-[13px] text-muted">
                    {c.players} taking part · {c.completed} completed
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:flex">
                  <button
                    type="button"
                    className="btn btn-secondary px-3"
                    onClick={() => setEditing({ id: c.id, draft: { title: c.title, description: c.description, kind: c.kind, target: c.target, game: c.game, startsAt: c.startsAt, endsAt: c.endsAt, active: c.active, featured: c.featured, sortOrder: c.sortOrder } })}
                  >
                    <Pencil size={16} aria-hidden="true" /> Edit
                  </button>
                  <button type="button" className="btn btn-secondary px-3 text-[#b42318]" onClick={() => setRemove(c)}>
                    <Trash2 size={16} aria-hidden="true" /> Delete
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <ResponsiveModal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing?.id ? 'Edit challenge' : 'New challenge'}
        footer={
          <>
            <button type="button" className="btn btn-secondary btn-lg" onClick={() => setEditing(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary btn-lg" onClick={save} disabled={action.busy}>
              {action.busy ? 'Saving…' : 'Save challenge'}
            </button>
          </>
        }
      >
        {d && (
          <div className="flex flex-col gap-3.5">
            <Field label="Title">{(a) => <input {...a} className="field" value={d.title} maxLength={80} onChange={(e) => set({ title: e.target.value })} />}</Field>
            <Field label="Description">{(a) => <input {...a} className="field" value={d.description} maxLength={300} onChange={(e) => set({ description: e.target.value })} />}</Field>
            <Field label="Type">
              {(a) => (
                <select {...a} className="field" value={d.kind} onChange={(e) => set({ kind: e.target.value as Draft['kind'] })}>
                  {Object.entries(KINDS).map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={d.kind === 'reach_score' ? 'Score to reach' : 'How many'}>
                {(a) => <input {...a} className="field" type="number" inputMode="numeric" min={1} value={d.target} onChange={(e) => set({ target: Number(e.target.value) })} />}
              </Field>
              <Field label={d.kind === 'reach_score' ? 'Game' : 'Game (optional)'}>
                {(a) => (
                  <select {...a} className="field" value={d.game ?? ''} onChange={(e) => set({ game: e.target.value || null })}>
                    <option value="">{d.kind === 'reach_score' ? 'Choose…' : 'Any game'}</option>
                    {games?.games.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
            </div>
            <div className="grid gap-3 xs:grid-cols-2">
              <Field label="Starts">{(a) => <input {...a} className="field" type="datetime-local" value={toDateInput(d.startsAt)} onChange={(e) => set({ startsAt: e.target.value })} />}</Field>
              <Field label="Ends">{(a) => <input {...a} className="field" type="datetime-local" value={toDateInput(d.endsAt)} onChange={(e) => set({ endsAt: e.target.value })} />}</Field>
            </div>
            <Toggle checked={d.active} onChange={(v) => set({ active: v })} label="Active" />
            <Toggle checked={d.featured} onChange={(v) => set({ featured: v })} label="Daily highlight" description="Shown as the daily challenge on the homepage." />
            <Notice tone="error">{action.error}</Notice>
          </div>
        )}
      </ResponsiveModal>

      <ConfirmDialog
        open={!!remove}
        title={`Delete “${remove?.title}”?`}
        message="Player progress for this challenge is removed too."
        confirmLabel="Delete challenge"
        danger
        busy={action.busy}
        onClose={() => setRemove(null)}
        onConfirm={() =>
          action.run(async () => {
            await api.delete(`/api/admin/challenges/${remove!.id}`);
            setRemove(null);
            invalidate('/api/challenges', '/api/home');
            reload();
          })
        }
      />
    </AdminPage>
  );
}
