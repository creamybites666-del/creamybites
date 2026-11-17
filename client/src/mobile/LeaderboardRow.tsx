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
        row.isMe && 'bg-blush',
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

/** Visual top-three podium (2nd · 1st · 3rd). Decorative; the ranked list below stays the accessible source. */
export function Podium({ rows, scoreFormat = 'number' }: { rows: LeaderboardRowData[]; scoreFormat?: 'number' | 'time-ms' }) {
  const [first, second, third] = rows;
  if (!first || !second || !third) return null;
  const steps = [
    { row: second, h: 'h-16 phone:h-20', tone: 'from-[#f1ebee] to-[#e2d6db]', delay: 1 },
    { row: first, h: 'h-24 phone:h-28', tone: 'from-[#fbe7b5] to-[#f0cf7d]', delay: 0 },
    { row: third, h: 'h-12 phone:h-14', tone: 'from-[#f8e0d0] to-[#ecc2a6]', delay: 2 },
  ];
  return (
    <div className="card-pink grid grid-cols-3 items-end gap-2 overflow-hidden px-3 pt-4 phone:gap-3" aria-hidden="true" data-testid="podium">
      {steps.map(({ row, h, tone, delay }) => (
        <div key={row.rank} className="anim-rise flex min-w-0 flex-col items-center" style={{ '--i': delay } as React.CSSProperties}>
          {row.rank === 1 && <span className="anim-bob -mb-1 text-xl">👑</span>}
          <Avatar avatar={row.avatar} size={row.rank === 1 ? 'lg' : 'md'} className={row.rank === 1 ? 'ring-2 ring-gold' : ''} />
          <span className="mt-1 w-full truncate text-center text-[13px] font-bold">{row.nickname}</span>
          <span className="text-[13px] font-semibold text-strawberry-ink tabular-nums">{formatScore(row.score, scoreFormat)}</span>
          <div className={cx('mt-1.5 flex w-full items-start justify-center rounded-t-xl bg-gradient-to-b pt-1.5', h, tone)}>
            <span className="font-display text-xl font-bold text-berry/70">{row.rank}</span>
          </div>
        </div>
      ))}
    </div>
  );
}
