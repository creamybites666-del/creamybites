import { useState } from 'react';
import { Link } from 'react-router';
import { Gamepad2, ListOrdered, Upload, Users } from 'lucide-react';
import { ErrorState, Skeleton } from '../../components/States';
import { useApi } from '../../hooks/useApi';
import { AdminPage } from './adminKit';

interface Analytics {
  totals: { players: number; activePlayers7d: number; sessions: number; sessions7d: number; scores: number; publishedGames: number; totalGames: number };
  sessionsPerDay: { date: string; sessions: number }[];
  topGames: { name: string; slug: string; sessions: number; players: number }[];
  timezone: string;
}

const nf = new Intl.NumberFormat('en-IN');

export default function AdminDashboard() {
  const { data, error, loading, reload } = useApi<Analytics>('/api/admin/analytics', { staleMs: 30_000 });
  return (
    <AdminPage
      title="Dashboard"
      description="How Creamy Bites is being played."
      actions={
        <Link to="/admin/games/new" className="btn btn-primary">
          <Upload size={17} aria-hidden="true" /> Add a game
        </Link>
      }
    >
      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : loading || !data ? (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      ) : (
        <>
          <ul className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat icon={<Users size={18} />} label="Players" value={data.totals.players} sub={`${nf.format(data.totals.activePlayers7d)} active this week`} />
            <Stat icon={<Gamepad2 size={18} />} label="Games played" value={data.totals.sessions} sub={`${nf.format(data.totals.sessions7d)} this week`} />
            <Stat icon={<ListOrdered size={18} />} label="Scores" value={data.totals.scores} />
            <Stat icon={<Gamepad2 size={18} />} label="Published games" value={data.totals.publishedGames} sub={`${data.totals.totalGames} total`} />
          </ul>
          <SessionsChart days={data.sessionsPerDay} timezone={data.timezone} />
          <TopGames games={data.topGames} />
        </>
      )}
    </AdminPage>
  );
}

function Stat({ icon, label, value, sub }: { icon: React.ReactNode; label: string; value: number; sub?: string }) {
  return (
    <li className="card flex flex-col gap-1 p-4">
      <span className="flex items-center gap-1.5 text-[13px] font-semibold text-muted-strong">
        <span className="text-strawberry-ink" aria-hidden="true">
          {icon}
        </span>
        {label}
      </span>
      <span className="text-2xl font-bold tabular-nums">{nf.format(value)}</span>
      {sub && <span className="text-[12px] text-muted">{sub}</span>}
    </li>
  );
}

function SessionsChart({ days, timezone }: { days: Analytics['sessionsPerDay']; timezone: string }) {
  const [active, setActive] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);
  const max = Math.max(1, ...days.map((d) => d.sessions));
  const total = days.reduce((s, d) => s + d.sessions, 0);
  const label = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  const shown = active !== null ? days[active]! : null;
  return (
    <section className="card p-4" aria-labelledby="sessions-chart">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="sessions-chart" className="font-sans text-[16px] font-bold">
            Games played per day
          </h2>
          <p className="text-[13px] text-muted">Last 14 days · {nf.format(total)} total · {timezone}</p>
        </div>
        <button type="button" className="btn btn-ghost min-h-10 px-3 text-[13px]" onClick={() => setShowTable((s) => !s)} aria-expanded={showTable}>
          {showTable ? 'Show chart' : 'Show table'}
        </button>
      </div>
      {showTable ? (
        <table className="mt-3 w-full text-[14px]">
          <thead>
            <tr className="text-left text-muted">
              <th className="py-1 font-semibold">Date</th>
              <th className="py-1 text-right font-semibold">Games played</th>
            </tr>
          </thead>
          <tbody>
            {days.map((d) => (
              <tr key={d.date} className="border-t border-soft-pink">
                <td className="py-1.5">{label(d.date)}</td>
                <td className="py-1.5 text-right tabular-nums">{d.sessions}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <>
          <p className="mt-2 h-5 text-[13px] font-semibold" aria-live="polite">
            {shown ? `${label(shown.date)}: ${shown.sessions} played` : ' '}
          </p>
          <div className="mt-1 flex h-40 items-end gap-[2px] border-b border-light-pink" onMouseLeave={() => setActive(null)}>
            {days.map((d, i) => (
              <button
                key={d.date}
                type="button"
                className="group flex h-full min-w-0 flex-1 items-end focus-visible:outline-offset-0"
                aria-label={`${label(d.date)}: ${d.sessions} games played`}
                onMouseEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onClick={() => setActive(i)}
              >
                <span
                  className="block w-full rounded-t-[4px] transition-colors"
                  style={{
                    height: `${Math.max((d.sessions / max) * 100, d.sessions ? 3 : 0)}%`,
                    background: active === i ? '#a72c5a' : '#c2356a',
                  }}
                />
              </button>
            ))}
          </div>
          <div className="mt-1.5 flex justify-between text-[12px] text-muted">
            <span>{label(days[0]!.date)}</span>
            <span>{label(days[days.length - 1]!.date)}</span>
          </div>
        </>
      )}
    </section>
  );
}

function TopGames({ games }: { games: Analytics['topGames'] }) {
  const max = Math.max(1, ...games.map((g) => g.sessions));
  return (
    <section className="card p-4" aria-labelledby="top-games">
      <h2 id="top-games" className="font-sans text-[16px] font-bold">
        Most played games
      </h2>
      <p className="text-[13px] text-muted">Last 30 days</p>
      {games.length === 0 ? (
        <p className="mt-3 text-[14px] text-muted">No plays yet.</p>
      ) : (
        <ol className="mt-3 flex flex-col gap-3">
          {games.map((g) => (
            <li key={g.slug || g.name} title={`${g.name}: ${g.sessions} plays by ${g.players} players`}>
              <div className="flex items-baseline justify-between gap-3 text-[14px]">
                <span className="min-w-0 truncate font-semibold">{g.name}</span>
                <span className="flex-none tabular-nums text-muted-strong">
                  {nf.format(g.sessions)} plays · {nf.format(g.players)} players
                </span>
              </div>
              <div className="mt-1 h-2 rounded-full bg-soft-pink" aria-hidden="true">
                <div className="h-full rounded-full bg-strawberry-ink" style={{ width: `${(g.sessions / max) * 100}%` }} />
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
