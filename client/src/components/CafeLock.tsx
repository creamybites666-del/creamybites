import { useEffect } from 'react';
import { Link } from 'react-router';
import { ArrowLeft, Lock, RefreshCw, Wifi } from 'lucide-react';
import { exitGameFullscreen } from '../games/fullscreen';
import { usePlayAccess } from '../hooks/usePlayAccess';
import type { PlayAccessData } from '../services/types';
import { CupcakeIllustration } from './Brand';

/** Shown in the game player when café-only mode is on and this visitor isn't on the café Wi-Fi. */
export function CafeLockedScreen({ access, onRetry }: { access: Partial<PlayAccessData> | null; onRetry: () => void }) {
  useEffect(() => {
    exitGameFullscreen();
  }, []);
  return (
    <div className="game-shell flex flex-col overflow-y-auto bg-cream">
      <header className="flex h-12 flex-none items-center border-b border-light-pink/70 bg-white px-1.5">
        <Link to="/games" className="btn btn-ghost min-h-11 px-2.5 text-[14px] text-berry" aria-label="Back to Games">
          <ArrowLeft size={20} aria-hidden="true" /> Games
        </Link>
      </header>
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-4 px-5 py-8 text-center">
        <div className="relative">
          <CupcakeIllustration className="anim-float w-32" />
          <span className="absolute -right-1 bottom-2 flex h-10 w-10 items-center justify-center rounded-full bg-berry text-white shadow-card" aria-hidden="true">
            <Lock size={18} />
          </span>
        </div>
        <h1 className="text-2xl font-semibold">Play at Creamy Bites 🧁</h1>
        <p className="text-muted-strong">Our games are played inside the café, on our Wi-Fi. Browsing the menu and leaderboards works anywhere.</p>
        <div className="card flex w-full items-start gap-3 p-4 text-left">
          <Wifi size={22} className="mt-0.5 flex-none text-strawberry-ink" aria-hidden="true" />
          <span>
            <strong className="block">Join the café Wi-Fi</strong>
            <span className="text-[14px] text-muted">
              {access?.wifiName ? (
                <>
                  Connect to <strong className="text-berry">{access.wifiName}</strong>, then tap the button below.
                </>
              ) : (
                'Ask our team for the Wi-Fi, then tap the button below.'
              )}
            </span>
          </span>
        </div>
        <button type="button" className="btn btn-primary btn-lg w-full" onClick={onRetry}>
          <RefreshCw size={18} aria-hidden="true" /> I've joined the Wi-Fi — try again
        </button>
        <p className="text-[12.5px] text-muted">Still locked on our Wi-Fi? Switch off mobile data, any VPN or iCloud Private Relay, then try again.</p>
      </main>
    </div>
  );
}

/** Small notice for the home/games pages while play is locked for this visitor. */
export function CafeLockNotice({ className = '' }: { className?: string }) {
  const { data } = usePlayAccess();
  if (!data?.cafeOnly || data.allowed) return null;
  return (
    <p className={`flex flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-2xl bg-berry px-4 py-2.5 text-center text-[13.5px] font-semibold text-white shadow-card ${className}`} role="status">
      <Wifi size={15} aria-hidden="true" /> Games unlock on the café Wi-Fi
      <span className="font-normal text-white/75">
        — join {data.wifiName ? <strong className="text-white">{data.wifiName}</strong> : 'our Wi-Fi'} to play.
      </span>
    </p>
  );
}
