import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { CalendarDays, CircleCheck, Hourglass, Target } from 'lucide-react';
import { CupcakeIllustration } from '../components/Brand';
import { ProgressRing } from '../components/Velvet';
import type { ChallengeData } from '../services/types';
import { cx, formatDate, timeLeft } from '../utils/format';

/** Live "time left" label, refreshed every 30 s. */
function useTimeLeft(endsAt: string) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => tick((n) => n + 1), 30_000);
    return () => window.clearInterval(t);
  }, []);
  const ms = new Date(endsAt).getTime() - Date.now();
  if (ms <= 0) return 'Ended';
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  if (h >= 48) return `${Math.floor(h / 24)} days left`;
  return h > 0 ? `${h}h ${String(m).padStart(2, '0')}m left` : `${Math.max(m, 1)} min left`;
}

export function ChallengeCard({ challenge, compact = false }: { challenge: ChallengeData; compact?: boolean }) {
  const done = !!challenge.completedAt;
  const pct = Math.round((Math.min(challenge.progress, challenge.target) / challenge.target) * 100);
  const showRaw = challenge.kind !== 'reach_score';
  const left = useTimeLeft(challenge.endsAt);
  if (!compact) return <ChallengeTile challenge={challenge} done={done} pct={pct} showRaw={showRaw} left={left} />;
  return (
    <article className={cx('card relative flex flex-1 flex-col gap-3 overflow-hidden p-4', done && 'ring-1 ring-strawberry/40')} data-testid="challenge-card">
      {compact && <CupcakeIllustration className="anim-float pointer-events-none absolute -right-3 -bottom-3 w-28 opacity-90" />}
      <div className={cx('flex items-start gap-3', compact && 'pr-20')}>
        {!compact && (
          <span className={cx('flex h-11 w-11 flex-none items-center justify-center rounded-2xl', done ? 'bg-strawberry-ink text-white' : 'bg-soft-pink text-strawberry-ink')} aria-hidden="true">
            {done ? <CircleCheck size={22} /> : <Target size={22} />}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <h3 className="font-sans text-[17px] leading-snug font-bold">{challenge.title}</h3>
          {challenge.description && <p className="mt-0.5 text-[13.5px] text-muted">{challenge.description}</p>}
          {challenge.game && (
            <Link to={`/games/${challenge.game.slug}`} className="relative z-10 mt-1 inline-block text-[14px] font-semibold text-strawberry-ink underline-offset-2 hover:underline">
              {challenge.game.name}
            </Link>
          )}
        </div>
      </div>
      <div className={cx('mt-auto', compact && 'pr-24')}>
        <div className="mb-1.5 flex items-center justify-between gap-2 text-[13px]">
          <span className="font-semibold">{done ? 'Completed — well played! ✓' : showRaw ? `${challenge.progress} / ${challenge.target}` : `Goal: ${challenge.target}`}</span>
          {!compact && <span className="text-muted">{pct}%</span>}
        </div>
        <div
          className="h-2.5 overflow-hidden rounded-full bg-[#f6e7d0]"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={challenge.target}
          aria-valuenow={Math.min(challenge.progress, challenge.target)}
          aria-label={`${challenge.title} progress`}
        >
          <div className="grow-x h-full rounded-full bg-gradient-to-r from-[#f3c34d] to-[#e8a92c] transition-[width] duration-500" style={{ width: `${pct}%` }} />
        </div>
      </div>
      {compact && !done && (
        <p className={cx('flex items-center gap-1.5 text-[12.5px] font-semibold text-muted-strong', compact && 'pr-24')}>
          <Hourglass size={13} className="anim-bob" aria-hidden="true" /> {left}
        </p>
      )}
      {!compact && (
        <p className="flex items-center gap-1.5 text-[13px] text-muted">
          <CalendarDays size={14} aria-hidden="true" />
          {done ? `Finished ${formatDate(challenge.completedAt!)}` : `Ends ${formatDate(challenge.endsAt)} · ${timeLeft(challenge.endsAt)}`}
        </p>
      )}
    </article>
  );
}

/** Challenges page card: gold progress ring, clear goal and a time-left pill. */
function ChallengeTile({ challenge, done, pct, showRaw, left }: { challenge: ChallengeData; done: boolean; pct: number; showRaw: boolean; left: string }) {
  return (
    <article className={cx('vt-challenge', done && 'is-done')} data-testid="challenge-card">
      <ProgressRing value={Math.min(challenge.progress, challenge.target)} max={challenge.target} size={76} stroke={8} label={`${challenge.title} progress`}>
        {done ? <CircleCheck size={28} className="text-[#c8973f]" aria-hidden="true" /> : `${pct}%`}
      </ProgressRing>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <h3 className="font-sans text-[17px] leading-snug font-bold">{challenge.title}</h3>
        {challenge.description && <p className="text-[13.5px] text-muted">{challenge.description}</p>}
        {challenge.game && (
          <Link to={`/games/${challenge.game.slug}`} className="w-fit text-[14px] font-semibold text-strawberry-ink underline-offset-2 hover:underline">
            {challenge.game.name}
          </Link>
        )}
        <p className="text-[14px] font-bold">
          {done ? 'Completed — well played!' : showRaw ? `${challenge.progress} / ${challenge.target}` : `Goal: ${challenge.target}`}
        </p>
        <div className="mt-0.5 flex flex-wrap gap-1.5">
          {done ? (
            <span className="vt-pill is-gold">
              <CalendarDays size={13} aria-hidden="true" /> Finished {formatDate(challenge.completedAt!)}
            </span>
          ) : (
            <span className="vt-pill">
              <Hourglass size={13} aria-hidden="true" /> {left} · ends {formatDate(challenge.endsAt)}
            </span>
          )}
        </div>
      </div>
    </article>
  );
}
