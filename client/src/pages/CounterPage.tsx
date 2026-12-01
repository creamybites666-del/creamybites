import { useCallback, useEffect, useMemo, useState } from 'react';
import { encode } from 'uqr';
import { Gamepad2, Globe, Maximize, Sparkles, Wifi, WifiOff } from 'lucide-react';
import { CupcakeIllustration, LogoBadge } from '../components/Brand';
import { ResponsiveImage } from '../components/ResponsiveImage';
import { useApi } from '../hooks/useApi';
import { useDocumentTitle } from '../hooks/useDom';
import type { GameSummary } from '../services/types';
import { cx } from '../utils/format';

const KEY_STORAGE = 'cb_counter_key';
const HEARTBEAT_MS = 30_000;
const SHOWCASE_MS = 6_000;
const clockFmt = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit' });

interface Beat {
  code: string;
  codeExpiresAt: number;
  cafeOnly: boolean;
  wifiEnabled: boolean;
  qrEnabled: boolean;
  wifiName: string;
  passMinutes: number;
  network: { value: string; family: string } | null;
}

function readKey() {
  const hash = new URLSearchParams(window.location.hash.slice(1));
  const fromHash = hash.get('key');
  if (fromHash) {
    try {
      localStorage.setItem(KEY_STORAGE, fromHash);
    } catch {
      /* storage blocked — keep using the in-memory key */
    }
    // Remove the secret from the address bar.
    history.replaceState(null, '', window.location.pathname);
    return fromHash;
  }
  try {
    return localStorage.getItem(KEY_STORAGE);
  } catch {
    return null;
  }
}

/** QR code drawn as an SVG path (no HTML injection). */
function QrSvg({ text, className }: { text: string; className?: string }) {
  const { path, size } = useMemo(() => {
    const qr = encode(text, { ecc: 'M', border: 1 });
    let d = '';
    qr.data.forEach((row, y) =>
      row.forEach((on, x) => {
        if (on) d += `M${x} ${y}h1v1h-1z`;
      }),
    );
    return { path: d, size: qr.size };
  }, [text]);
  return (
    <svg viewBox={`0 0 ${size} ${size}`} className={className} shapeRendering="crispEdges" role="img" aria-label="QR code">
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#2b1720" />
    </svg>
  );
}

/** Wi-Fi symbol whose arcs light up in turn, with soft rings radiating behind it. */
function WifiBeacon({ className }: { className?: string }) {
  return (
    <span className={cx('relative flex flex-none items-center justify-center', className)} aria-hidden="true">
      <span className="beacon-ring absolute inset-0 rounded-full border border-[#e6c986]/50" />
      <span className="beacon-ring absolute inset-0 rounded-full border border-[#f58aab]/50 [animation-delay:-1.8s]" />
      <span className="relative flex h-full w-full items-center justify-center rounded-full bg-gradient-to-br from-[#f58aab] via-[#e75480] to-[#a3164f] shadow-[0_18px_40px_-14px_rgb(231_84_128/0.9),inset_0_1px_0_rgb(255_255_255/0.35)]">
        <svg viewBox="0 0 48 48" className="h-[56%] w-[56%]" fill="none" stroke="#fff" strokeWidth="4.2" strokeLinecap="round">
          <path className="beacon-wave [animation-delay:0.9s]" d="M5 18.5a27 27 0 0 1 38 0" />
          <path className="beacon-wave [animation-delay:0.6s]" d="M11.5 25a18 18 0 0 1 25 0" />
          <path className="beacon-wave [animation-delay:0.3s]" d="M18 31.5a9 9 0 0 1 12 0" />
          <circle cx="24" cy="38" r="2.6" fill="#fff" stroke="none" />
        </svg>
      </span>
    </span>
  );
}

/** Slow cross-fading showcase of the café's games. */
function GameShowcase({ games }: { games: GameSummary[] }) {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (games.length < 2) return;
    const t = window.setInterval(() => setIndex((i) => (i + 1) % games.length), SHOWCASE_MS);
    return () => window.clearInterval(t);
  }, [games.length]);
  const current = games[index % Math.max(1, games.length)];

  return (
    <div className="relative aspect-[4/3] w-full overflow-hidden rounded-[32px] bg-[#2b1720] shadow-[0_50px_100px_-40px_rgb(0_0_0/0.95)] ring-1 ring-white/15">
      {games.length === 0 ? (
        <div className="flex h-full flex-col items-center justify-center gap-3 bg-[radial-gradient(circle_at_50%_40%,rgb(231_84_128/0.35),transparent_65%)]">
          <CupcakeIllustration className="anim-float w-40" />
          <p className="font-display text-2xl font-semibold">Fresh games are baking</p>
        </div>
      ) : (
        <>
          {games.map((g, k) => (
            <div key={g.id} className={cx('absolute inset-0 transition-opacity duration-[1400ms] ease-out', k === index ? 'opacity-100' : 'opacity-0')} aria-hidden={k !== index}>
              <div className={cx('absolute inset-0', k === index && 'hero-slides-kenburns')}>
                <ResponsiveImage image={g.thumbnail} alt="" sizes="(min-width: 1024px) 46vw, 92vw" aspect="auto" className="h-full w-full" priority={k === 0} />
              </div>
            </div>
          ))}
          <div className="absolute inset-0 bg-gradient-to-b from-[#1c0d15]/95 via-[#1c0d15]/20 to-transparent" aria-hidden="true" />
          <div className="absolute inset-x-0 top-0 flex items-start justify-between gap-4 p-6 sm:p-8">
            <div className="min-w-0" aria-live="polite">
              <p className="text-[12px] font-semibold tracking-[0.24em] text-[#e6c986] uppercase">Now playing at Creamy Bites</p>
              <p className="mt-1 truncate font-display text-[clamp(1.6rem,3vw,2.6rem)] leading-tight font-semibold">{current.name}</p>
              {current.shortDescription && <p className="mt-0.5 line-clamp-1 text-white/70">{current.shortDescription}</p>}
            </div>
            {games.length > 1 && (
              <div className="mt-2 flex flex-none gap-1.5" aria-hidden="true">
                {games.map((g, k) => (
                  <span key={g.id} className={cx('h-1.5 rounded-full transition-all duration-500', k === index ? 'w-6 bg-[#e6c986]' : 'w-1.5 bg-white/35')} />
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Wi-Fi beacon / counter display for a device on the café Wi-Fi (shop PC, tablet or old phone).
 * Every 30 s it tells the server "this is the café network" (so changing broadband addresses are
 * followed automatically) and invites customers to join the Wi-Fi. When counter codes are switched
 * on it also shows the rotating Play Pass QR.
 */
export default function CounterPage() {
  useDocumentTitle('Play at Creamy Bites');
  const [key] = useState(readKey);
  const [beat, setBeat] = useState<Beat | null>(null);
  const [status, setStatus] = useState<'loading' | 'ok' | 'unlinked' | 'offline'>(key ? 'loading' : 'unlinked');
  const [now, setNow] = useState(Date.now());
  const { data: gameData } = useApi<{ games: GameSummary[] }>(key ? '/api/games' : null, { staleMs: 10 * 60_000 });

  const heartbeat = useCallback(async () => {
    if (!key) return;
    try {
      const res = await fetch('/api/counter/heartbeat', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Counter-Key': key },
        body: '{}',
      });
      if (res.status === 401) {
        setStatus('unlinked');
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      setBeat((await res.json()) as Beat);
      setStatus('ok');
    } catch {
      setStatus((s) => (s === 'unlinked' ? s : 'offline'));
    }
  }, [key]);

  useEffect(() => {
    void heartbeat();
    const t = window.setInterval(heartbeat, HEARTBEAT_MS);
    return () => window.clearInterval(t);
  }, [heartbeat]);

  // With the QR backup on, refresh right after the code rotates.
  useEffect(() => {
    if (!beat?.qrEnabled) return;
    const wait = Math.max(500, beat.codeExpiresAt - Date.now() + 400);
    const t = window.setTimeout(heartbeat, wait);
    return () => window.clearTimeout(t);
  }, [beat, heartbeat]);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  // Keep the screen on.
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } };
    const acquire = () => nav.wakeLock?.request('screen').then((l) => (lock = l)).catch(() => {});
    acquire();
    const onVis = () => document.visibilityState === 'visible' && acquire();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      lock?.release().catch(() => {});
    };
  }, []);

  const showcase = useMemo(() => {
    const all = gameData?.games ?? [];
    const withArt = all.filter((g) => g.thumbnail);
    return (withArt.length ? withArt : all).slice(0, 8);
  }, [gameData]);

  if (status === 'unlinked') {
    return (
      <div className="flex min-h-svh flex-col items-center justify-center gap-4 bg-[#1c0d15] p-8 text-center text-white">
        <LogoBadge className="w-24" />
        <h1 className="font-display text-3xl font-semibold">This Wi-Fi beacon isn't linked yet</h1>
        <p className="max-w-md text-white/70">
          On the admin site, open <strong>Café play</strong> and tap <strong>Create beacon link</strong>, then open that link on this device while it's
          connected to the café Wi-Fi.
        </p>
      </div>
    );
  }

  const host = window.location.host;
  const wifi = beat?.wifiEnabled !== false;
  const qr = !!beat?.qrEnabled;
  const secondsLeft = beat ? Math.max(0, Math.ceil((beat.codeExpiresAt - now) / 1000)) : 0;
  const qrUrl = qr && beat ? `${window.location.origin}/pass?c=${beat.code}` : `${window.location.origin}/games`;
  const qrTitle = !wifi ? 'Scan to unlock the games' : qr ? 'On mobile data? Scan to unlock' : 'Scan to open the games';

  return (
    <div className="relative min-h-svh overflow-hidden bg-[#1c0d15] text-white">
      {/* Backdrop: drifting berry + gold light, fine dot texture and a vignette. */}
      <div className="pointer-events-none absolute inset-0" aria-hidden="true">
        <div className="beacon-aurora absolute -top-[30vmax] -right-[20vmax] h-[75vmax] w-[75vmax] rounded-full bg-[radial-gradient(circle,rgb(231_84_128/0.4),transparent_62%)]" />
        <div className="beacon-aurora absolute -bottom-[35vmax] -left-[25vmax] h-[70vmax] w-[70vmax] rounded-full bg-[radial-gradient(circle,rgb(201_164_92/0.28),transparent_60%)] [animation-delay:-9s]" />
        <div className="absolute inset-0 opacity-[0.06] [background-image:radial-gradient(rgb(255_255_255)_1px,transparent_1px)] [background-size:22px_22px]" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_50%,rgb(0_0_0/0.5))]" />
      </div>

      <div className="relative mx-auto flex min-h-svh max-w-[1440px] flex-col px-5 py-5 sm:px-10 sm:py-7 lg:px-14">
        <header className="flex items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <LogoBadge className="w-12 sm:w-14" />
            <div className="min-w-0">
              <p className="truncate font-display text-xl font-semibold sm:text-2xl">Creamy Bites</p>
              <p className="truncate text-[11px] font-semibold tracking-[0.24em] text-[#e6c986] uppercase sm:text-[12px]">Game lounge<span className="hidden sm:inline"> · Love at first bite</span></p>
            </div>
          </div>
          <div className="flex flex-none items-center gap-3">
            <p className="font-display text-xl text-white/80 tabular-nums sm:text-2xl">{clockFmt.format(now)}</p>
            <button
              type="button"
              className="flex h-11 w-11 items-center justify-center rounded-full border border-white/20 bg-white/5 text-white/80 backdrop-blur transition hover:bg-white/10"
              onClick={() => document.documentElement.requestFullscreen?.().catch(() => {})}
              aria-label="Full screen"
            >
              <Maximize size={18} aria-hidden="true" />
            </button>
          </div>
        </header>

        <main className="grid flex-1 grid-cols-[minmax(0,1fr)] items-center gap-10 py-8 lg:grid-cols-[1.05fr_0.95fr] lg:gap-16 lg:py-6">
          <section className="flex min-w-0 flex-col items-center gap-6 text-center lg:items-start lg:gap-7 lg:text-left">
            <p className="inline-flex items-center gap-2 rounded-full border border-[#e6c986]/35 bg-[#e6c986]/10 px-4 py-1.5 text-[13px] font-semibold text-[#f3dca4]">
              <Sparkles size={15} aria-hidden="true" /> Free games while you're with us
            </p>
            <h1 className="font-display text-[clamp(2.75rem,6.4vw,5.75rem)] leading-[0.96] font-semibold tracking-tight">
              {wifi ? (
                <>
                  Join our Wi-Fi
                  <br />
                  <span className="beacon-gold-text italic">&amp; play.</span>
                </>
              ) : (
                <>
                  Play at
                  <br />
                  <span className="beacon-gold-text italic">Creamy Bites.</span>
                </>
              )}
            </h1>

            {wifi && (
              <div className="w-full max-w-xl overflow-hidden rounded-[28px] border border-white/15 bg-white/[0.07] shadow-[0_40px_80px_-40px_rgb(0_0_0/0.9),inset_0_1px_0_rgb(255_255_255/0.12)] backdrop-blur-xl">
                <div className="flex items-center gap-4 p-4 sm:gap-5 sm:p-6">
                  <WifiBeacon className="h-16 w-16 sm:h-24 sm:w-24" />
                  <div className="min-w-0 text-left">
                    <p className="text-[12px] font-semibold tracking-[0.24em] text-[#e6c986] uppercase">Wi-Fi network</p>
                    <p className="truncate font-display text-[clamp(1.5rem,3.8vw,3.1rem)] leading-tight font-semibold" data-testid="wifi-name">
                      {beat?.wifiName || 'Ask us for the Wi-Fi'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 border-t border-dashed border-white/20 bg-black/10 px-5 py-3.5 text-left text-[15px] text-white/75 sm:px-6">
                  <Globe size={17} className="flex-none text-[#e6c986]" aria-hidden="true" />
                  <span className="min-w-0">
                    Then open <strong className="break-all text-white">{host}</strong> and tap any game.
                  </span>
                </div>
              </div>
            )}

            <ol className="grid w-full max-w-xl grid-cols-3 gap-2.5 sm:gap-3">
              {[
                { icon: Wifi, title: wifi ? 'Connect' : 'Scan', text: wifi ? 'to our Wi-Fi' : 'the code here' },
                { icon: Globe, title: 'Open', text: 'our games page' },
                { icon: Gamepad2, title: 'Play', text: 'free, on your phone' },
              ].map((s, i) => (
                <li key={s.title} className="rounded-2xl border border-white/10 bg-white/[0.04] p-3 text-left sm:p-4">
                  <span className="flex items-center gap-2">
                    <span className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-gradient-to-br from-[#f3dca4] to-[#c9a45c] text-[13px] font-bold text-[#2b1720]">
                      {i + 1}
                    </span>
                    <s.icon size={17} className="text-white/60" aria-hidden="true" />
                  </span>
                  <p className="mt-2 font-semibold sm:text-[17px]">{s.title}</p>
                  <p className="text-[12.5px] text-white/60 sm:text-[13.5px]">{s.text}</p>
                </li>
              ))}
            </ol>
          </section>

          <section className="relative mx-auto w-full max-w-[640px] min-w-0 pb-2 lg:max-w-none lg:pb-10" aria-label="Games and QR code">
            <GameShowcase games={showcase} />
            <div
              className={cx(
                'relative z-10 mx-auto -mt-10 flex w-fit max-w-full items-center gap-4 rounded-[26px] bg-white p-3 pr-5 text-[#2b1720] shadow-[0_30px_70px_-25px_rgb(0_0_0/0.95)] ring-4 ring-white/10',
                'lg:absolute lg:-bottom-2 lg:-left-10 lg:mt-0',
              )}
            >
              <QrSvg text={qrUrl} className={cx('flex-none rounded-xl', !wifi ? 'h-40 w-40 sm:h-48 sm:w-48' : 'h-28 w-28 sm:h-32 sm:w-32')} />
              <div className="min-w-0 text-left">
                <p className="text-[11px] font-bold tracking-[0.2em] text-[#c2356a] uppercase">{qr ? 'Play Pass' : 'Shortcut'}</p>
                <p className="max-w-[13rem] font-display text-lg leading-tight font-semibold sm:text-xl">{qrTitle}</p>
                {qr && beat ? (
                  <>
                    <p className="mt-1 font-mono text-2xl font-bold tracking-[0.22em]" aria-live="polite" data-testid="counter-code">
                      {beat.code}
                    </p>
                    <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-[#f6e3ea]" aria-hidden="true">
                      <div className="h-full rounded-full bg-gradient-to-r from-[#e75480] to-[#c9a45c] transition-[width] duration-1000 ease-linear" style={{ width: `${(secondsLeft / 60) * 100}%` }} />
                    </div>
                    <p className="mt-1 text-[12px] text-[#7a5563]">New code in {secondsLeft}s</p>
                  </>
                ) : (
                  <p className="mt-1 text-[13px] text-[#7a5563]">Opens the games on your phone</p>
                )}
              </div>
            </div>
          </section>
        </main>

        <footer className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[12.5px] text-white/50">
          <p className="flex items-center gap-2" role="status">
            {status === 'offline' ? (
              <>
                <WifiOff size={14} aria-hidden="true" /> Can't reach Creamy Bites — check this device's internet.
              </>
            ) : (
              <>
                <span className="live-dot" aria-hidden="true" /> Wi-Fi beacon online
                {beat?.network ? ` · café Wi-Fi registered (${beat.network.family === 'ipv6' ? 'IPv6' : 'IPv4'})` : ''}
                {beat && !beat.cafeOnly ? ' · café-only mode is off' : ''}
              </>
            )}
          </p>
          <p className="hidden sm:block">Leaderboards reset every week — come back and beat your score!</p>
        </footer>
      </div>
    </div>
  );
}
