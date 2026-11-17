import { cx } from '../utils/format';

export const AVATAR_EMOJI: Record<string, { emoji: string; label: string; bg: string }> = {
  cupcake: { emoji: '🧁', label: 'Cupcake', bg: '#FCE4EC' },
  donut: { emoji: '🍩', label: 'Donut', bg: '#FFF0F5' },
  cookie: { emoji: '🍪', label: 'Cookie', bg: '#F7EBDD' },
  cake: { emoji: '🍰', label: 'Cake', bg: '#FCE4EC' },
  strawberry: { emoji: '🍓', label: 'Strawberry', bg: '#FFE5EA' },
  icecream: { emoji: '🍦', label: 'Ice cream', bg: '#FFF4E3' },
  croissant: { emoji: '🥐', label: 'Croissant', bg: '#F9EEDC' },
  chocolate: { emoji: '🍫', label: 'Chocolate', bg: '#F3E6E1' },
  lollipop: { emoji: '🍭', label: 'Lollipop', bg: '#F5E6F7' },
  cherry: { emoji: '🍒', label: 'Cherry', bg: '#FFE6E6' },
  pancake: { emoji: '🥞', label: 'Pancakes', bg: '#FBF0DC' },
  pudding: { emoji: '🍮', label: 'Pudding', bg: '#FFF3DD' },
};

export const AVATAR_KEYS = Object.keys(AVATAR_EMOJI);

const SIZES = { xs: 'h-7 w-7 text-sm', sm: 'h-9 w-9 text-lg', md: 'h-11 w-11 text-xl', lg: 'h-16 w-16 text-3xl', xl: 'h-20 w-20 text-4xl' };

export function Avatar({ avatar, size = 'sm', className, label }: { avatar?: string | null; size?: keyof typeof SIZES; className?: string; label?: string }) {
  const a = AVATAR_EMOJI[avatar ?? ''] ?? AVATAR_EMOJI.cupcake!;
  return (
    <span
      className={cx('inline-flex flex-none items-center justify-center rounded-[30%] ring-1 ring-[#c9a45c]/40 shadow-sm', SIZES[size], className)}
      style={{ background: a.bg }}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <span className="leading-none">{a.emoji}</span>
    </span>
  );
}
