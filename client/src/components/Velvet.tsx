import { useId, type ReactNode } from 'react';
import { cx } from '../utils/format';

/** Velvet page hero (the Games page look): marquee bulbs, gold-foil edge, gilded title. */
export function VelvetHero({
  eyebrow,
  title,
  lede,
  titleId,
  children,
  className,
}: {
  eyebrow: string;
  title: ReactNode;
  lede?: ReactNode;
  titleId?: string;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <section className={cx('vt-hero', className)} aria-labelledby={titleId}>
      <div className="vt-bulbs" aria-hidden="true">
        {Array.from({ length: 16 }, (_, i) => (
          <i key={i} style={{ '--b': i } as React.CSSProperties} />
        ))}
      </div>
      <span className="vt-eyebrow">{eyebrow}</span>
      <h1 id={titleId} className="vt-title">
        {title}
      </h1>
      {lede && <p className="vt-lede">{lede}</p>}
      {children && <div className="vt-hero-body">{children}</div>}
    </section>
  );
}

/** Gold progress ring. Decorative unless `label` is given (then it is the progressbar). */
export function ProgressRing({
  value,
  max,
  size = 64,
  stroke = 7,
  children,
  label,
}: {
  value: number;
  max: number;
  size?: number;
  stroke?: number;
  children?: ReactNode;
  label?: string;
}) {
  const id = useId().replace(/:/g, '');
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  return (
    <div
      className="vt-ring"
      style={{ width: size, height: size }}
      {...(label
        ? { role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': max, 'aria-valuenow': Math.min(value, max), 'aria-label': label }
        : { 'aria-hidden': true })}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <defs>
          <linearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#f9e2a2" />
            <stop offset="55%" stopColor="#e8a92c" />
            <stop offset="100%" stopColor="#e75480" />
          </linearGradient>
        </defs>
        <circle className="vt-ring-track" cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} />
        <circle
          className="vt-ring-fill"
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={`url(#g${id})`}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct)}
        />
      </svg>
      {children && <span className="vt-ring-label">{children}</span>}
    </div>
  );
}
