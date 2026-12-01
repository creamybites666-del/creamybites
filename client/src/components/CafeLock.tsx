import { useEffect, useId, useState } from 'react';
import { Link } from 'react-router';
import { ArrowLeft, Lock, QrCode, Wifi } from 'lucide-react';
import { exitGameFullscreen } from '../games/fullscreen';
import { invalidate } from '../hooks/useApi';
import { setCachedPlayAccess, usePlayAccess } from '../hooks/usePlayAccess';
import { api, errorMessage } from '../services/api';
import type { PlayAccessData } from '../services/types';
import { CupcakeIllustration } from './Brand';

const timeFmt = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit' });

/** Six-letter code from the counter screen → Play Pass. */
export function PassCodeForm({ onUnlocked, initialCode = '', autoSubmit = false }: { onUnlocked?: (access: PlayAccessData) => void; initialCode?: string; autoSubmit?: boolean }) {
  const id = useId();
  const [code, setCode] = useState(initialCode.toUpperCase());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (value = code) => {
    setBusy(true);
    setError(null);
    try {
      await api.post('/api/play/pass', { code: value });
      invalidate('/api/play', '/api/games/');
      const fresh = await api.get<PlayAccessData>('/api/play/access');
      setCachedPlayAccess(fresh);
      onUnlocked?.(fresh);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (autoSubmit && initialCode) void submit(initialCode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <form
      className="flex w-full flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      noValidate
    >
      <label htmlFor={id} className="label text-center">
        Code from the counter screen
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          className="field text-center font-mono text-xl tracking-[0.35em] uppercase"
          inputMode="text"
          autoCapitalize="characters"
          autoComplete="one-time-code"
          maxLength={6}
          placeholder="ABC123"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
          aria-invalid={error ? 'true' : 'false'}
          aria-describedby={error ? `${id}-err` : undefined}
        />
        <button type="submit" className="btn btn-primary flex-none px-5" disabled={busy || code.length < 6}>
          {busy ? '…' : 'Unlock'}
        </button>
      </div>
      {error && (
        <p id={`${id}-err`} className="error-text text-center" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

/** Shown in the game player when café-only mode is on and this visitor isn't at the café. */
export function CafeLockedScreen({ access, onUnlocked }: { access: Partial<PlayAccessData> | null; onUnlocked: () => void }) {
  useEffect(() => {
    exitGameFullscreen();
  }, []);
  const wifi = access?.wifiEnabled !== false;
  const qr = access?.qrEnabled === true;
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
        <p className="text-muted-strong">
          Our games are played inside the café{wifi ? ', on our Wi-Fi' : ''}. Browsing the menu and leaderboards works anywhere.
        </p>
        <ol className="flex w-full flex-col gap-2 text-left">
          {wifi && (
            <li className="card flex items-start gap-3 p-3.5">
              <Wifi size={20} className="mt-0.5 flex-none text-strawberry-ink" aria-hidden="true" />
              <span>
                <strong className="block">Join the café Wi-Fi</strong>
                <span className="text-[14px] text-muted">
                  {access?.wifiName ? (
                    <>
                      Connect to <strong className="text-berry">{access.wifiName}</strong>, then open the game again.
                    </>
                  ) : (
                    'Ask our team for the Wi-Fi, then open the game again.'
                  )}
                </span>
              </span>
            </li>
          )}
          {qr && (
            <li className="card flex items-start gap-3 p-3.5">
              <QrCode size={20} className="mt-0.5 flex-none text-strawberry-ink" aria-hidden="true" />
              <span>
                <strong className="block">{wifi ? 'Or scan the QR at the counter' : 'Scan the QR at the counter'}</strong>
                <span className="text-[14px] text-muted">On mobile data? Scan the code on the counter screen, or type its 6 letters below.</span>
              </span>
            </li>
          )}
        </ol>
        {qr && <PassCodeForm onUnlocked={onUnlocked} />}
        {wifi && (
          <button type="button" className={qr ? 'btn btn-secondary' : 'btn btn-primary btn-lg w-full'} onClick={onUnlocked}>
            I've joined the Wi-Fi — try again
          </button>
        )}
        {wifi && <p className="text-[12.5px] text-muted">Still locked on our Wi-Fi? Switch off any VPN or iCloud Private Relay, then try again.</p>}
      </main>
    </div>
  );
}

/** Small notice for the home/games pages while play is locked for this visitor. */
export function CafeLockNotice({ className = '' }: { className?: string }) {
  const { data } = usePlayAccess();
  if (!data?.cafeOnly) return null;
  if (data.allowed) {
    if (data.via !== 'pass' || !data.passExpiresAt) return null;
    return (
      <p className={`flex items-center justify-center gap-2 rounded-full bg-white/80 px-4 py-2 text-center text-[13px] font-semibold text-muted-strong shadow-sm ${className}`}>
        <QrCode size={15} className="text-strawberry-ink" aria-hidden="true" /> Play Pass active until {timeFmt.format(new Date(data.passExpiresAt))}
      </p>
    );
  }
  return (
    <p className={`flex flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-2xl bg-berry px-4 py-2.5 text-center text-[13.5px] font-semibold text-white shadow-card ${className}`} role="status">
      <Lock size={15} aria-hidden="true" /> Games unlock inside the café
      <span className="font-normal text-white/75">
        — join {data.wifiName ? <strong className="text-white">{data.wifiName}</strong> : 'the café Wi-Fi'}
        {data.qrEnabled ? ' or scan the counter QR' : ' to play'}.
      </span>
    </p>
  );
}
