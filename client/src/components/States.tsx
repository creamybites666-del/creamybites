import type { ReactNode } from 'react';
import { RefreshCw, WifiOff } from 'lucide-react';
import { ApiError, errorMessage } from '../services/api';
import { cx } from '../utils/format';

export function EmptyState({
  title,
  message,
  icon = '🧁',
  action,
  className,
}: {
  title: string;
  message?: ReactNode;
  icon?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx('card flex flex-col items-center gap-2 px-5 py-8 text-center', className)} role="status">
      <div className="anim-float mb-1 flex h-14 w-14 items-center justify-center rounded-full bg-blush text-2xl" aria-hidden="true">
        {icon}
      </div>
      <h3 className="text-lg font-semibold">{title}</h3>
      {message && <p className="max-w-sm text-[14px] text-muted">{message}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry, className }: { error: unknown; onRetry?: () => void; className?: string }) {
  const offline = error instanceof ApiError && error.code === 'network';
  return (
    <div className={cx('card flex flex-col items-center gap-2 px-5 py-8 text-center', className)} role="alert">
      <div className="mb-1 flex h-14 w-14 items-center justify-center rounded-full bg-blush text-strawberry-ink" aria-hidden="true">
        {offline ? <WifiOff size={24} /> : <span className="text-2xl">🍰</span>}
      </div>
      <h3 className="text-lg font-semibold">{offline ? "You're offline" : 'Oops, a crumb fell out'}</h3>
      <p className="max-w-sm text-[14px] text-muted">{errorMessage(error)}</p>
      {onRetry && (
        <button type="button" className="btn btn-secondary mt-2" onClick={onRetry}>
          <RefreshCw size={16} aria-hidden="true" /> Try again
        </button>
      )}
    </div>
  );
}

export function Skeleton({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return <div className={cx('skeleton', className)} style={style} aria-hidden="true" />;
}

export function GameGridSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="game-grid" aria-busy="true" aria-label="Loading games">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="card overflow-hidden">
          <Skeleton className="rounded-none" style={{ aspectRatio: '4 / 3' }} />
          <div className="space-y-2 p-3">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-3 w-1/2" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function SectionHeader({ title, action, id, subtitle }: { title: string; action?: ReactNode; id?: string; subtitle?: string }) {
  return (
    <div className="mb-3 flex items-end justify-between gap-3">
      <div className="min-w-0">
        <h2 id={id} className="section-title">
          {title}
        </h2>
        {subtitle && <p className="mt-0.5 text-[14px] text-muted">{subtitle}</p>}
      </div>
      {action && <div className="flex-none">{action}</div>}
    </div>
  );
}
