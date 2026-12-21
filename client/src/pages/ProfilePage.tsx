import { useState } from 'react';
import { Link } from 'react-router';
import { Gamepad2, Heart, Info, Pencil, Target, Trash2, Trophy } from 'lucide-react';
import { Avatar } from '../components/Avatar';
import { ResponsiveImage } from '../components/ResponsiveImage';
import { ConfirmDialog, ResponsiveModal } from '../components/ResponsiveModal';
import { ErrorState, SectionHeader, Skeleton } from '../components/States';
import { useApi } from '../hooks/useApi';
import { useDocumentTitle } from '../hooks/useDom';
import { usePlayer } from '../hooks/usePlayer';
import { PlayerNameForm } from '../mobile/PlayerForm';
import { errorMessage } from '../services/api';
import type { ProfileData } from '../services/types';
import { formatDate, formatScore, relativeTime } from '../utils/format';

export default function ProfilePage() {
  useDocumentTitle('Your profile');
  const { player, loading } = usePlayer();
  if (loading) {
    return (
      <div className="page-container space-y-3 pt-6">
        <Skeleton className="h-24" />
        <Skeleton className="h-20" />
      </div>
    );
  }
  if (!player) {
    return (
      <div className="page-container mx-auto max-w-lg pt-6">
        <section className="card p-5" aria-labelledby="new-player">
          <h1 id="new-player" className="page-title">
            What's your name, player?
          </h1>
          <p className="mt-1 mb-4 text-muted">Pick a nickname to save your best scores and track challenges. No account needed.</p>
          <PlayerNameForm idPrefix="profile" />
        </section>
        <GuestNotice />
      </div>
    );
  }
  return <Profile />;
}

function GuestNotice() {
  return (
    <p className="mt-4 flex gap-2 rounded-2xl bg-blush p-3.5 text-[13px] text-muted-strong">
      <Info size={16} className="mt-0.5 flex-none" aria-hidden="true" />
      <span>
        Your guest profile lives in this browser. Clearing your browser data or switching devices will start a fresh profile — we never ask for an
        email, phone number or password.
      </span>
    </p>
  );
}

function Profile() {
  const { player, deletePlayer } = usePlayer();
  const { data, error, loading, reload } = useApi<ProfileData>('/api/guest/me/profile', { staleMs: 5_000 });
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const stats = [
    { label: 'Games played', value: data?.stats.gamesPlayed ?? 0, icon: Gamepad2 },
    { label: 'Different games', value: data?.stats.differentGames ?? 0, icon: Trophy },
    { label: 'Challenges done', value: data?.stats.challengesCompleted ?? 0, icon: Target },
  ];

  return (
    <div className="page-container flex flex-col gap-5 pt-4 lg:pt-8">
      <section className="vt-member" aria-labelledby="player-name">
        <div className="mb-4 flex items-center justify-between gap-3">
          <span className="vt-eyebrow">Player card</span>
          <button type="button" className="vt-glass-btn" onClick={() => setEditing(true)}>
            <Pencil size={16} aria-hidden="true" /> <span className="hidden xs:inline">Edit</span>
            <span className="sr-only xs:hidden">Edit name</span>
          </button>
        </div>
        <div className="flex items-center gap-4">
          <span className="vt-member-avatar">
            <Avatar avatar={player!.avatar} size="xl" className="ring-0 shadow-none" />
          </span>
          <div className="min-w-0 flex-1">
            <h1 id="player-name" className="vt-member-name [overflow-wrap:anywhere]">
              {player!.nickname}
            </h1>
            <p className="mt-0.5 text-[13.5px] text-[#fff0f5]/75">
              Guest player{player!.createdAt ? ` · since ${formatDate(player!.createdAt)}` : ''}
            </p>
          </div>
        </div>
        <ul className="vt-stats" aria-label="Statistics">
          {stats.map((s) => (
            <li key={s.label}>
              <s.icon size={16} className="text-[#f4cf7a]/80" aria-hidden="true" />
              <span className="vt-stat-value">{loading && !data ? '–' : s.value}</span>
              <span className="vt-stat-label">{s.label}</span>
            </li>
          ))}
        </ul>
      </section>

      {!!error && !data && <ErrorState error={error} onRetry={reload} />}

      {data?.favouriteGame && (
        <section aria-labelledby="fav-heading">
          <SectionHeader id="fav-heading" title="Favourite game" />
          <Link to={`/games/${data.favouriteGame.slug}`} className="vt-trophy max-w-md">
            <ResponsiveImage image={data.favouriteGame.thumbnail} alt="" sizes="96px" className="w-24 flex-none rounded-2xl" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[16px] font-bold">{data.favouriteGame.name}</span>
              <span className="text-[13px] text-muted">Your most played game</span>
            </span>
            <Heart size={18} className="flex-none text-strawberry" fill="currentColor" aria-hidden="true" />
          </Link>
        </section>
      )}

      <section aria-labelledby="pb-heading">
        <SectionHeader id="pb-heading" title="Personal bests" />
        {data && data.personalBests.length > 0 ? (
          <ul className="vt-trophies" data-testid="personal-bests">
            {data.personalBests.map((pb) => (
              <li key={`${pb.game.id}-${pb.variant ?? ''}`}>
                <Link to={`/leaderboard/${pb.game.slug}${pb.variant ? `?level=${encodeURIComponent(pb.variant)}` : ''}`} className="vt-trophy">
                  <span className="vt-trophy-thumb">
                    <ResponsiveImage image={pb.game.thumbnail} alt="" sizes="64px" aspect="1 / 1" />
                    <span className="vt-trophy-cup" aria-hidden="true">
                      <Trophy size={13} />
                    </span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-bold">{pb.game.name}</span>
                    {pb.variantLabel && <span className="badge mt-0.5">{pb.variantLabel}</span>}
                  </span>
                  <span className="vt-trophy-score">{formatScore(pb.score, pb.game.scoreFormat)}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <div className="card flex items-center gap-3 p-4">
            <span className="flex h-11 w-11 flex-none items-center justify-center rounded-2xl bg-[#fff3d6] text-[#c8973f]" aria-hidden="true">
              <Trophy size={20} />
            </span>
            <p className="text-[14px] text-muted">{loading ? 'Loading…' : 'Play a game with scores to put your first trophy on the shelf.'}</p>
          </div>
        )}
      </section>

      <section aria-labelledby="recent-heading">
        <SectionHeader id="recent-heading" title="Recent games" />
        {data && data.recent.length > 0 ? (
          <ul className="card vt-timeline overflow-hidden">
            {data.recent.map((r, i) => (
              <li key={i}>
                <span className="vt-timeline-thumb">
                  <ResponsiveImage image={r.game.thumbnail} alt="" sizes="52px" aspect="1 / 1" />
                </span>
                <div className="min-w-0 flex-1">
                  <Link to={`/games/${r.game.slug}`} className="block truncate font-semibold hover:text-strawberry-ink">
                    {r.game.name}
                  </Link>
                  <p className="text-[12px] text-muted">{relativeTime(r.startedAt)}</p>
                </div>
                {r.bestScore !== null && <span className="font-bold text-strawberry-ink tabular-nums">{formatScore(r.bestScore, r.game.scoreFormat)}</span>}
              </li>
            ))}
          </ul>
        ) : (
          <div className="card flex items-center gap-3 p-4">
            <span className="flex h-11 w-11 flex-none items-center justify-center rounded-2xl bg-soft-pink text-strawberry-ink" aria-hidden="true">
              <Gamepad2 size={20} />
            </span>
            <p className="flex-1 text-[14px] text-muted">{loading ? 'Loading…' : 'Your recent games will show up here.'}</p>
            {!loading && (
              <Link to="/games" className="btn btn-primary flex-none px-4">
                Play
              </Link>
            )}
          </div>
        )}
      </section>

      <section aria-labelledby="privacy-heading" className="mt-2">
        <h2 id="privacy-heading" className="section-title mb-2">
          Your data
        </h2>
        <GuestNotice />
        <button type="button" className="btn btn-ghost mt-3 text-[#b42318]" onClick={() => setConfirmDelete(true)}>
          <Trash2 size={16} aria-hidden="true" /> Delete my player data
        </button>
      </section>

      <ResponsiveModal open={editing} onClose={() => setEditing(false)} title="Edit your player">
        <PlayerNameForm idPrefix="edit" submitLabel="Save changes" onSaved={() => setEditing(false)} />
      </ResponsiveModal>

      <ConfirmDialog
        open={confirmDelete}
        title="Delete your player data?"
        message={
          <>
            This permanently removes your nickname, scores, personal bests and challenge progress. This can't be undone.
            {deleteError && <span className="error-text block">{deleteError}</span>}
          </>
        }
        confirmLabel="Delete everything"
        danger
        busy={deleting}
        onClose={() => setConfirmDelete(false)}
        onConfirm={async () => {
          setDeleting(true);
          setDeleteError(null);
          try {
            await deletePlayer();
            setConfirmDelete(false);
          } catch (err) {
            setDeleteError(errorMessage(err));
          } finally {
            setDeleting(false);
          }
        }}
      />
    </div>
  );
}
