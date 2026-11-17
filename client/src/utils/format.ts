import type { ImageAsset } from '../services/types';

export function formatScore(value: number | null | undefined, format: 'number' | 'time-ms' = 'number') {
  if (value === null || value === undefined) return '—';
  if (format === 'time-ms') {
    const totalMs = Math.max(0, Math.round(value));
    const minutes = Math.floor(totalMs / 60000);
    const seconds = Math.floor((totalMs % 60000) / 1000);
    const hundredths = Math.floor((totalMs % 1000) / 10);
    return minutes > 0
      ? `${minutes}:${String(seconds).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`
      : `${seconds}.${String(hundredths).padStart(2, '0')}s`;
  }
  return new Intl.NumberFormat('en-IN').format(value);
}

export function formatPrice(price: number | null, currency = 'INR') {
  if (price === null || price === undefined) return null;
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency,
      maximumFractionDigits: Number.isInteger(price) ? 0 : 2,
    }).format(price);
  } catch {
    return `${currency} ${price}`;
  }
}

const dateFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' });
const dateTimeFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export function formatDate(iso: string | Date) {
  return dateFmt.format(new Date(iso));
}
export function formatDateTime(iso: string | Date) {
  return dateTimeFmt.format(new Date(iso));
}

export function relativeTime(iso: string | Date) {
  const diff = new Date(iso).getTime() - Date.now();
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  const abs = Math.abs(diff);
  if (abs < 60_000) return 'just now';
  if (abs < 3_600_000) return rtf.format(Math.round(diff / 60_000), 'minute');
  if (abs < 86_400_000) return rtf.format(Math.round(diff / 3_600_000), 'hour');
  return rtf.format(Math.round(diff / 86_400_000), 'day');
}

export function timeLeft(iso: string) {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return 'Ended';
  const h = Math.floor(ms / 3_600_000);
  if (h >= 48) return `${Math.floor(h / 24)} days left`;
  if (h >= 1) return `${h}h left`;
  return `${Math.max(1, Math.floor(ms / 60_000))} min left`;
}

export function imageSrcSet(img: ImageAsset) {
  return img.widths.map((w) => `${img.base}-${w}.webp ${w}w`).join(', ');
}

export function imageSrc(img: ImageAsset, preferred = 480) {
  const w = img.widths.find((x) => x >= preferred) ?? img.widths[img.widths.length - 1];
  return `${img.base}-${w}.webp`;
}

export const CATEGORY_LABELS: Record<string, string> = {
  arcade: 'Arcade',
  puzzle: 'Puzzle',
  memory: 'Memory',
  racing: 'Racing',
  strategy: 'Strategy',
  quiz: 'Quiz',
  reflex: 'Reflex',
  creative: 'Creative',
  music: 'Music',
  adventure: 'Adventure',
  cooking: 'Cooking',
};

export function categoryLabel(c: string) {
  return CATEGORY_LABELS[c] ?? c.charAt(0).toUpperCase() + c.slice(1);
}

export function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(' ');
}
