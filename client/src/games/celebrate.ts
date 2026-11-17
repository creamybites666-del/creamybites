/**
 * Tiny dependency-free confetti burst + haptic tap for "new personal best" moments.
 * Runs on a temporary <canvas> over the page; skipped entirely for prefers-reduced-motion.
 */
const COLORS = ['#E75480', '#F8B4C9', '#C9A45C', '#FFD6E7', '#FFFFFF', '#F3C34D'];

export function celebrate(anchor?: HTMLElement | null) {
  try {
    navigator.vibrate?.([18, 40, 26]);
  } catch {
    /* not supported */
  }
  if (typeof window === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const host = anchor ?? document.body;
  const rect = host.getBoundingClientRect();
  const canvas = document.createElement('canvas');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = rect.width * dpr;
  canvas.height = rect.height * dpr;
  Object.assign(canvas.style, {
    position: 'fixed',
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    pointerEvents: 'none',
    zIndex: '60',
  } satisfies Partial<CSSStyleDeclaration>);
  canvas.setAttribute('aria-hidden', 'true');
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.remove();
    return;
  }
  ctx.scale(dpr, dpr);

  const w = rect.width;
  const h = rect.height;
  const count = Math.round(Math.min(90, Math.max(40, w / 6)));
  const parts = Array.from({ length: count }, (_, i) => {
    const fromLeft = i % 2 === 0;
    return {
      x: fromLeft ? w * 0.15 : w * 0.85,
      y: h * 0.35,
      vx: (fromLeft ? 1 : -1) * (2 + Math.random() * 5),
      vy: -7 - Math.random() * 6,
      size: 5 + Math.random() * 6,
      rot: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.3,
      color: COLORS[i % COLORS.length]!,
      shape: i % 3,
    };
  });

  const start = performance.now();
  const DURATION = 1700;
  const frame = (t: number) => {
    const elapsed = t - start;
    ctx.clearRect(0, 0, w, h);
    const fade = Math.max(0, 1 - Math.max(0, elapsed - DURATION * 0.6) / (DURATION * 0.4));
    for (const p of parts) {
      p.vy += 0.32;
      p.vx *= 0.985;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vr;
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      if (p.shape === 0) ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      else if (p.shape === 1) {
        ctx.beginPath();
        ctx.arc(0, 0, p.size / 2.6, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // little heart
        const s = p.size / 10;
        ctx.beginPath();
        ctx.moveTo(0, 3 * s);
        ctx.bezierCurveTo(-5 * s, -1 * s, -2 * s, -5 * s, 0, -2 * s);
        ctx.bezierCurveTo(2 * s, -5 * s, 5 * s, -1 * s, 0, 3 * s);
        ctx.fill();
      }
      ctx.restore();
    }
    if (elapsed < DURATION) requestAnimationFrame(frame);
    else canvas.remove();
  };
  requestAnimationFrame(frame);
}

/** Short haptic confirmation where supported (Android); silently ignored elsewhere. */
export function tapFeedback() {
  try {
    navigator.vibrate?.(12);
  } catch {
    /* not supported */
  }
}
