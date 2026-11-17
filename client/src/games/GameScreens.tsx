import { useRef } from 'react';
import { Link } from 'react-router';
import { ArrowLeft, RefreshCw, RotateCw } from 'lucide-react';
import { LogoCupcake } from '../components/Brand';
import { parentMessage } from './protocol';

export function GameLoadingScreen({ name }: { name: string }) {
  return (
    <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-cream p-6 text-center" role="status" aria-live="polite">
      <LogoCupcake className="w-16 animate-pulse" />
      <p className="font-display text-lg font-semibold">Getting {name} ready…</p>
      <span className="h-1.5 w-40 overflow-hidden rounded-full bg-soft-pink" aria-hidden="true">
        <span className="block h-full w-1/2 animate-[cb-load_1.1s_ease-in-out_infinite] rounded-full bg-strawberry" />
      </span>
    </div>
  );
}

export function GameErrorScreen({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-cream p-6 text-center" role="alert">
      <span className="text-4xl" aria-hidden="true">
        🍩
      </span>
      <h2 className="text-xl font-semibold">This game hit a sticky spot</h2>
      <p className="max-w-xs text-[14px] text-muted">{message}</p>
      <div className="mt-1 flex flex-wrap justify-center gap-2">
        <button type="button" className="btn btn-primary btn-lg" onClick={onRetry}>
          <RefreshCw size={17} aria-hidden="true" /> Try again
        </button>
        <Link to="/games" className="btn btn-secondary btn-lg">
          <ArrowLeft size={17} aria-hidden="true" /> Back to Games
        </Link>
      </div>
    </div>
  );
}

export function RotateNotice({ want, onDismiss }: { want: 'landscape' | 'portrait'; onDismiss: () => void }) {
  return (
    <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 bg-cream/97 p-6 text-center" role="dialog" aria-labelledby="rotate-title">
      <RotateCw size={44} className="text-strawberry-ink motion-safe:animate-[spin_2.4s_ease-in-out_infinite]" aria-hidden="true" />
      <h2 id="rotate-title" className="text-xl font-semibold">
        Rotate your phone
      </h2>
      <p className="max-w-xs text-[14px] text-muted">This game plays best in {want} mode. Turn your device and the game will fit the screen.</p>
      <button type="button" className="btn btn-secondary" onClick={onDismiss}>
        Play anyway
      </button>
    </div>
  );
}

const PAD_KEYS = [
  { key: 'up', label: 'Up', area: '1 / 2', path: 'M12 6l-6 8h12z' },
  { key: 'left', label: 'Left', area: '2 / 1', path: 'M6 12l8-6v12z' },
  { key: 'right', label: 'Right', area: '2 / 3', path: 'M18 12l-8-6v12z' },
  { key: 'down', label: 'Down', area: '3 / 2', path: 'M12 18l-6-8h12z' },
] as const;

/** On-screen controls, only for games that declare "dpad". Sends CB_INPUT messages to the game. */
export function DirectionPad({ post }: { post: (type: 'CB_INPUT', payload: Record<string, unknown>) => void }) {
  return (
    <div className="grid grid-cols-3 grid-rows-3 gap-1" style={{ width: 150, height: 150 }} role="group" aria-label="Direction buttons">
      {PAD_KEYS.map((k) => (
        <PadButton key={k.key} k={k.key} label={k.label} post={post} style={{ gridArea: k.area }}>
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
            <path d={k.path} fill="currentColor" />
          </svg>
        </PadButton>
      ))}
    </div>
  );
}

export function ActionButtons({ post }: { post: (type: 'CB_INPUT', payload: Record<string, unknown>) => void }) {
  return (
    <div className="flex items-end gap-3" role="group" aria-label="Action buttons">
      <PadButton k="b" label="B" post={post} className="h-14 w-14 rounded-full text-lg font-bold">
        B
      </PadButton>
      <PadButton k="a" label="A" post={post} className="mb-6 h-16 w-16 rounded-full text-lg font-bold">
        A
      </PadButton>
    </div>
  );
}

function PadButton({
  k,
  label,
  post,
  children,
  className = 'rounded-2xl',
  style,
}: {
  k: string;
  label: string;
  post: (type: 'CB_INPUT', payload: Record<string, unknown>) => void;
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}) {
  const down = useRef(false);
  const send = (pressed: boolean) => {
    if (down.current === pressed) return;
    down.current = pressed;
    post('CB_INPUT', { key: k, pressed });
  };
  return (
    <button
      type="button"
      aria-label={label}
      className={`flex items-center justify-center bg-white text-berry shadow-card select-none active:bg-soft-pink ${className}`}
      style={{ touchAction: 'none', minWidth: 44, minHeight: 44, ...style }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        send(true);
      }}
      onPointerUp={() => send(false)}
      onPointerCancel={() => send(false)}
      onLostPointerCapture={() => send(false)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') send(true);
      }}
      onKeyUp={(e) => {
        if (e.key === 'Enter' || e.key === ' ') send(false);
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {children}
    </button>
  );
}

// Re-exported for tests/docs.
export { parentMessage };
