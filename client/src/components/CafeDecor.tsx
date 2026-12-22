import type { CSSProperties } from 'react';
import { CakeSlice, Cherry, ChefHat, Coffee, Cookie, Croissant, Donut, IceCreamCone, type LucideIcon } from 'lucide-react';
import { cx } from '../utils/format';

/**
 * Café and bakery decorations. All purely decorative (aria-hidden), drawn as thin line
 * icons in gold and berry at low opacity so they add warmth without competing with the
 * games — premium design keeps gold to lines and small accents.
 */

const TREATS = { coffee: Coffee, croissant: Croissant, donut: Donut, cake: CakeSlice, cookie: Cookie, cherry: Cherry, cone: IceCreamCone, chef: ChefHat } satisfies Record<string, LucideIcon>;
export type Treat = keyof typeof TREATS;

export type Doodle = { kind: Treat; top: string; left: string; size: number; rotate?: number; tone?: 'gold' | 'berry' | 'pink'; delay?: number };

/** Line-drawn treats scattered behind a section, drifting gently. */
export function CafeScatter({ items, className }: { items: Doodle[]; className?: string }) {
  return (
    <div className={cx('cafe-scatter', className)} aria-hidden="true">
      {items.map((d, i) => {
        const Icon = TREATS[d.kind];
        return (
          <span
            key={i}
            className={cx('cafe-doodle', `is-${d.tone ?? 'gold'}`)}
            style={{ top: d.top, left: d.left, '--r': `${d.rotate ?? 0}deg`, '--d': `${d.delay ?? i * 0.7}s` } as CSSProperties}
          >
            <Icon size={d.size} strokeWidth={1.6} />
          </span>
        );
      })}
    </div>
  );
}

/** Striped café awning with a scalloped edge. */
export function Awning({ className }: { className?: string }) {
  return <div className={cx('cafe-awning', className)} aria-hidden="true" />;
}

/** A coffee cup with curling steam. */
export function SteamingCup({ className, size = 40 }: { className?: string; size?: number }) {
  return (
    <span className={cx('cafe-cup', className)} style={{ '--cup': `${size}px` } as CSSProperties} aria-hidden="true">
      <span className="cafe-steam">
        <i />
        <i />
        <i />
      </span>
      <Coffee size={size} strokeWidth={1.7} />
    </span>
  );
}

/** Menu-card ornament: gold rule · treat · gold rule. */
export function MenuDivider({ kind = 'croissant', className }: { kind?: Treat; className?: string }) {
  const Icon = TREATS[kind];
  return (
    <div className={cx('cafe-divider', className)} aria-hidden="true">
      <span />
      <Icon size={18} strokeWidth={1.7} />
      <span />
    </div>
  );
}
