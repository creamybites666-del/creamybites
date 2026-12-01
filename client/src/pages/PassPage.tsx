import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { CheckCircle2, Gamepad2 } from 'lucide-react';
import { PassCodeForm } from '../components/CafeLock';
import { CupcakeIllustration } from '../components/Brand';
import { useDocumentTitle } from '../hooks/useDom';
import type { PlayAccessData } from '../services/types';

const timeFmt = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit' });

/** Landing page for the counter QR code: /pass?c=CODE → Play Pass. */
export default function PassPage() {
  useDocumentTitle('Play Pass');
  const [params] = useSearchParams();
  const code = (params.get('c') ?? '').toUpperCase();
  const [unlocked, setUnlocked] = useState<PlayAccessData | null>(null);

  return (
    <div className="page-container flex flex-col items-center pt-8 pb-4">
      <section className="card flex w-full max-w-md flex-col items-center gap-4 p-6 text-center">
        <CupcakeIllustration className="anim-float w-28" />
        {unlocked?.allowed ? (
          <>
            <h1 className="flex items-center gap-2 text-2xl font-semibold">
              <CheckCircle2 size={26} className="text-[#2f7d4f]" aria-hidden="true" /> You're in!
            </h1>
            <p className="text-muted-strong">
              Games are unlocked on this phone
              {unlocked.passExpiresAt ? <> until <strong className="text-berry">{timeFmt.format(new Date(unlocked.passExpiresAt))}</strong></> : null}. Enjoy your
              treats!
            </p>
            <Link to="/games" className="btn btn-primary btn-lg w-full">
              <Gamepad2 size={18} aria-hidden="true" /> Choose a game
            </Link>
          </>
        ) : (
          <>
            <h1 className="text-2xl font-semibold">Unlock the games</h1>
            <p className="text-muted-strong">{code ? 'Checking your code…' : 'Type the 6-letter code shown on the counter screen.'}</p>
            <PassCodeForm initialCode={code} autoSubmit={!!code} onUnlocked={setUnlocked} />
          </>
        )}
      </section>
    </div>
  );
}
