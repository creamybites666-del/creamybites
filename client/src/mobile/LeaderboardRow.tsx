import { Avatar } from '../components/Avatar';
import type { LeaderboardRowData } from '../services/types';
import { cx, formatDate, formatScore } from '../utils/format';

const MEDALS: Record<number, { bg: string; ring: string; label: string }> = {
  1: { bg: '#F7E7C4', ring: '#C9A45C', label: '1st place' },
  2: { bg: '#ECE7EA', ring: '#A99AA1', label: '2nd place' },
  3: { bg: '#F6DCCB', ring: '#C08A64', label: '3rd place' },
};

export function RankBadge({ rank }: { rank: number }) {
  const medal = MEDALS[rank];
  return (
    <span
      className={cx(
        'inline-flex h-8 min-w-8 flex-none items-center justify-center rounded-full px-1.5 text-[14px] font-bold tabular-nums',
        !medal && 'text-muted-strong',
      )}
      style={medal ? { background: medal.bg, boxShadow: `inset 0 0 0 1.5px ${medal.ring}` } : undefined}
      aria-label={medal ? medal.label : `Rank ${rank}`}
    >
      {rank}
    </span>
  );
}

export function LeaderboardRow({
  row,
  scoreFormat = 'number',
  showDate = true,
  index,
}: {
  row: LeaderboardRowData;
  scoreFormat?: 'number' | 'time-ms';
  showDate?: boolean;
  /** When set, the row animates in with a stagger. */
  index?: number;
}) {
  return (
    <li
      style={index !== undefined ? ({ '--i': Math.min(index, 10) } as React.CSSProperties) : undefined}
      className={cx(
        'flex min-h-14 items-center gap-2.5 px-3 py-2 phone:gap-3 phone:px-4',
        index !== undefined && 'anim-rise',
        row.isMe && 'bg-[#fff6e3] shadow-[inset_3px_0_0_#c9a45c]',
        row.rank <= 3 && 'font-semibold',
      )}
      data-testid="leaderboard-row"
    >
      <RankBadge rank={row.rank} />
      <Avatar avatar={row.avatar} size="sm" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px]">
          {row.nickname}
          {row.isMe && <span className="badge ml-1.5 align-middle">You</span>}
        </p>
        {showDate && <p className="text-[12px] font-normal text-muted">{formatDate(row.achievedAt)}</p>}
      </div>
      <span className="flex-none text-right text-[15px] font-bold tabular-nums">{formatScore(row.score, scoreFormat)}</span>
    </li>
  );
}

/**
 * Top-three podium on a gold-lit stage (2nd · 1st · 3rd) with gold, silver and bronze foil.
 * Shows from the first score; empty places read "Your spot?". Decorative — the ranked list
 * below stays the accessible source.
 */
export function Podium({ rows, scoreFormat = 'number' }: { rows: LeaderboardRowData[]; scoreFormat?: 'number' | 'time-ms' }) {
  if (!rows[0]) return null;
  const order = [2, 1, 3];
  return (
    <div className="vt-podium" aria-hidden="true" data-testid="podium">
      {order.map((rank) => {
        const row = rows[rank - 1];
        const isFirst = rank === 1;
        return (
          <div key={rank} className={cx('vt-place', !row && 'is-open')} data-rank={rank}>
            {isFirst && <span className="vt-crown">👑</span>}
            {row ? (
              <span className="vt-place-avatar">
                <Avatar avatar={row.avatar} size={isFirst ? 'lg' : 'md'} className="ring-0 shadow-none" />
              </span>
            ) : (
              <span className="vt-open-seat">?</span>
            )}
            <span className="vt-place-name">{row ? row.nickname : 'Your spot?'}</span>
            <span className="vt-place-score">{row ? formatScore(row.score, scoreFormat) : '—'}</span>
            <div className="vt-step">
              <span>{rank}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
