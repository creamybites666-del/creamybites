import wordmark240 from '../assets/logo-wordmark-240.webp';
import wordmark480 from '../assets/logo-wordmark-480.webp';
import full320 from '../assets/logo-full-320.webp';
import full640 from '../assets/logo-full-640.webp';
import full640jpg from '../assets/logo-full-640.jpg';
import cupcake from '../assets/logo-cupcake-280.webp';
import badge192 from '../assets/logo-badge-192.webp';
import badge384 from '../assets/logo-badge-384.webp';
import badge384jpg from '../assets/logo-badge-384.jpg';
import { cx } from '../utils/format';

/**
 * Original Creamy Bites logo artwork (never redrawn).
 * `mix-blend-multiply` lets the logo's paper background melt into light surfaces.
 */
export function LogoWordmark({ className }: { className?: string }) {
  return (
    <img
      src={wordmark240}
      srcSet={`${wordmark240} 240w, ${wordmark480} 480w`}
      sizes="120px"
      width={240}
      height={100}
      alt="Creamy Bites"
      className={cx('h-10 w-auto mix-blend-multiply select-none', className)}
      draggable={false}
      decoding="async"
    />
  );
}

export function LogoFull({ className, eager = false, sizes = '200px' }: { className?: string; eager?: boolean; sizes?: string }) {
  return (
    <picture>
      <source type="image/webp" srcSet={`${full320} 320w, ${full640} 640w`} sizes={sizes} />
      <img
        src={full640jpg}
        width={640}
        height={656}
        alt="Creamy Bites — Love at first bite"
        className={cx('h-auto mix-blend-multiply select-none', className)}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        draggable={false}
      />
    </picture>
  );
}

/** The original full logo presented in a round cream badge with a thin gold ring. */
export function LogoBadge({ className, eager = true, label = 'Creamy Bites' }: { className?: string; eager?: boolean; label?: string }) {
  return (
    <span
      className={cx('inline-flex aspect-square flex-none items-center justify-center overflow-hidden rounded-full bg-[#fffaf3] p-[5px] shadow-[0_4px_14px_-6px_rgb(84_43_58/0.35)] ring-2 ring-gold/70', className)}
      role="img"
      aria-label={label}
    >
      <picture className="block h-full w-full">
        <source type="image/webp" srcSet={`${badge192} 192w, ${badge384} 384w`} sizes="80px" />
        <img
          src={badge384jpg}
          width={384}
          height={404}
          alt=""
          className="h-full w-full object-contain mix-blend-multiply select-none"
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          draggable={false}
        />
      </picture>
    </span>
  );
}

export function LogoCupcake({ className }: { className?: string }) {
  return (
    <img
      src={cupcake}
      width={230}
      height={280}
      alt=""
      aria-hidden="true"
      className={cx('h-auto mix-blend-multiply select-none', className)}
      draggable={false}
      decoding="async"
    />
  );
}

/** Instagram glyph (lucide no longer ships brand icons). Stroke style matches lucide outlines. */
export function InstagramIcon({ size = 20, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <rect x="2.5" y="2.5" width="19" height="19" rx="5.5" />
      <circle cx="12" cy="12" r="4.2" />
      <circle cx="17.4" cy="6.6" r="0.6" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Decorative strawberry-cupcake illustration for the hero (pure SVG, ~3 KB, no image request). */
export function CupcakeIllustration({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 240 230" className={className} aria-hidden="true" fill="none">
      <defs>
        <linearGradient id="cb-frost" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FBC7D7" />
          <stop offset="1" stopColor="#F28DAC" />
        </linearGradient>
        <linearGradient id="cb-liner" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#E9B98C" />
          <stop offset="1" stopColor="#C98B58" />
        </linearGradient>
        <radialGradient id="cb-berry" cx="0.35" cy="0.35" r="0.8">
          <stop offset="0" stopColor="#FF6B7D" />
          <stop offset="1" stopColor="#D61F45" />
        </radialGradient>
      </defs>
      {/* plate */}
      <ellipse cx="128" cy="214" rx="96" ry="12" fill="#F3C9D7" opacity="0.7" />
      {/* liner */}
      <path d="M70 140h116l-14 72H84z" fill="url(#cb-liner)" />
      {[84, 98, 112, 126, 140, 154, 168].map((x, i) => (
        <path key={x} d={`M${x + 1} 140l${i < 3 ? 3 : i > 3 ? -3 : 0} 72`} stroke="#B97C4A" strokeWidth="2" opacity="0.55" />
      ))}
      <path d="M66 140c6-8 118-8 124 0 2 4-2 7-6 7H72c-4 0-8-3-6-7z" fill="#D9A06E" />
      {/* frosting swirl */}
      <path d="M58 138c-10-18 8-30 26-30h88c20 0 34 14 24 30-6 8-132 8-138 0z" fill="url(#cb-frost)" />
      <path d="M72 112c-6-16 10-26 26-26h60c18 0 30 12 22 26-6 6-102 6-108 0z" fill="url(#cb-frost)" />
      <path d="M88 88c-4-14 8-22 22-22h36c14 0 24 10 16 22-6 5-68 5-74 0z" fill="url(#cb-frost)" />
      <path d="M106 68c-2-14 10-24 22-20 12 4 14 16 8 22-8 3-24 3-30-2z" fill="url(#cb-frost)" />
      {/* frosting highlights */}
      <path d="M74 128c18 4 72 5 110-2M86 102c14 3 52 4 82-2M100 80c10 2 32 2 50-2" stroke="#FFE3EC" strokeWidth="4" strokeLinecap="round" opacity="0.9" />
      {/* strawberry on top */}
      <path d="M128 52c-14-4-26 6-22 20 3 10 14 18 20 20 8-4 18-12 20-22 2-12-8-20-18-18z" fill="url(#cb-berry)" />
      <path d="M118 46c6-6 14-8 20-4-2 4-6 6-10 6 4 2 6 6 4 10-4-2-8-4-10-8-2 4-6 4-10 4 2-4 4-6 6-8z" fill="#3E9A4D" />
      {[
        [118, 62],
        [128, 58],
        [134, 70],
        [122, 74],
        [128, 82],
        [116, 70],
      ].map(([x, y]) => (
        <ellipse key={`${x}-${y}`} cx={x} cy={y} rx="1.4" ry="2.2" fill="#FFE8A8" />
      ))}
      {/* loose strawberry */}
      <g transform="translate(26 170) rotate(-18)">
        <path d="M18 2C6 0-2 10 2 22c3 8 12 14 16 16 6-3 14-10 16-18 2-10-6-18-16-18z" fill="url(#cb-berry)" />
        <path d="M10 0c5-4 12-5 16-1-2 3-5 4-8 4 3 2 4 5 2 8-3-2-6-3-8-6-2 3-5 3-8 3 2-3 4-6 6-8z" fill="#3E9A4D" />
      </g>
      {/* hearts */}
      <path d="M206 40c0-6 8-8 10-2 2-6 10-4 10 2 0 6-10 12-10 12s-10-6-10-12z" fill="none" stroke="#E75480" strokeWidth="2.4" />
      <path d="M30 70c0-4 5-5 6-1 1-4 6-3 6 1 0 4-6 8-6 8s-6-4-6-8z" fill="#F8B4C9" />
      <circle cx="212" cy="112" r="3" fill="#C9A45C" />
      <circle cx="44" cy="124" r="2.4" fill="#C9A45C" />
    </svg>
  );
}

/** Small decorative dessert line illustration (kept for compact spots). */
export function DessertDoodle({ className }: { className?: string }) {
  return <CupcakeIllustration className={className} />;
}
