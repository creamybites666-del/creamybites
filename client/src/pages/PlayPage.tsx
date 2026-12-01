import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { AnimatePresence, LazyMotion, domAnimation, m } from 'framer-motion';
import { ArrowLeft, Maximize, Minimize, RotateCcw, Trophy, UserPlus } from 'lucide-react';
import { ResponsiveModal } from '../components/ResponsiveModal';
import { EmptyState } from '../components/States';
import { useApi } from '../hooks/useApi';
import { useDocumentTitle, useMediaQuery } from '../hooks/useDom';
import { usePlayer } from '../hooks/usePlayer';
import { invalidate } from '../hooks/useApi';
import { PlayerNameForm } from '../mobile/PlayerForm';
import { ActionButtons, DirectionPad, GameErrorScreen, GameLoadingScreen, RotateNotice } from '../games/GameScreens';
import { gameSandbox, isSameOriginGame, originOf, randomNonce, type GameMessage } from '../games/protocol';
import { useGameBridge } from '../games/useGameBridge';
import { celebrate as burst } from '../games/celebrate';
import { canFullscreen, enterGameFullscreen, exitGameFullscreen, fullscreenPending, holdFullscreenForPlayer, isFullscreen as docIsFullscreen } from '../games/fullscreen';
import { ApiError, api, errorMessage } from '../services/api';
import type { GameDetails, LaunchData, PlayAccessData, ScoreResult, SessionStart } from '../services/types';
import { CafeLockedScreen } from '../components/CafeLock';
import { setCachedPlayAccess } from '../hooks/usePlayAccess';
import { cx, formatScore } from '../utils/format';

interface GameResponse {
  game: GameDetails;
  personalBest: { score: number; achievedAt: string } | null;
}

type Toast = { id: number; text: string; tone: 'good' | 'info' | 'warn' };

const LOAD_TIMEOUT_MS = 25_000;

export default function PlayPage() {
  const { slug = '' } = useParams();
  const { data, error } = useApi<GameResponse>(`/api/games/${encodeURIComponent(slug)}`);
  // Signed launch link (café-only mode) or the open link — refused when play is locked here.
  const launch = useApi<LaunchData>(`/api/play/launch/${encodeURIComponent(slug)}`, { staleMs: 0 });
  useDocumentTitle(data ? `Playing ${data.game.name}` : 'Play');
  const launchError = launch.error instanceof ApiError ? launch.error : null;
  const locked = launchError?.status === 403 && launchError.code === 'cafe_only';
  useEffect(() => {
    if (launch.data) setCachedPlayAccess(launch.data.access);
  }, [launch.data]);

  if (locked) {
    return <CafeLockedScreen access={(launchError?.details as PlayAccessData | undefined) ?? null} onUnlocked={launch.reload} />;
  }

  if (error) {
    const notFound = error instanceof ApiError && error.status === 404;
    return (
      <div className="game-shell flex items-center justify-center bg-cream p-4">
        <EmptyState
          icon="🎮"
          title={notFound ? 'Game not found' : "We couldn't load this game"}
          message={notFound ? 'This game may have been taken off the menu.' : errorMessage(error)}
          action={
            <Link to="/games" className="btn btn-primary btn-lg">
              <ArrowLeft size={18} aria-hidden="true" /> Back to Games
            </Link>
          }
        />
      </div>
    );
  }
  if (!data || (!launch.data && !launch.error)) {
    return (
      <div className="game-shell relative bg-cream">
        <GameLoadingScreen name="your game" />
      </div>
    );
  }
  if (!launch.data?.url) {
    return (
      <div className="game-shell flex items-center justify-center bg-cream p-4">
        <EmptyState icon="🧁" title="This game isn't available right now" action={<Link to="/games" className="btn btn-primary btn-lg">Back to Games</Link>} />
      </div>
    );
  }
  // Games with levels have one best per level; it is shown once the game reports which level was played.
  const initialBest = data.game.scoreVariants.length ? null : (data.personalBest?.score ?? null);
  return <GamePlayer key={data.game.slug} game={data.game} launchUrl={launch.data.url} initialBest={initialBest} />;
}

function GamePlayer({ game, launchUrl, initialBest }: { game: GameDetails; launchUrl: string; initialBest: number | null }) {
  const { player, loading: playerLoading } = usePlayer();
  const shellRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const gamesOrigin = useMemo(() => originOf(launchUrl), [launchUrl]);
  const opaqueOrigin = useMemo(() => isSameOriginGame(launchUrl), [launchUrl]);

  const [session, setSession] = useState<{ id: string | null; nonce: string } | null>(null);
  const [frameKey, setFrameKey] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [fatal, setFatal] = useState<string | null>(null);
  const [score, setScore] = useState<number | null>(null);
  const [best, setBest] = useState<number | null>(initialBest);
  const [bestLabel, setBestLabel] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [askName, setAskName] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(() => docIsFullscreen());
  // Opened from a shared link or refresh (no tap yet): offer a one-tap switch to full screen.
  const [offerFullscreen, setOfferFullscreen] = useState(() => canFullscreen() && !docIsFullscreen() && !fullscreenPending());
  const [rotateDismissed, setRotateDismissed] = useState(false);

  const portrait = useMediaQuery('(orientation: portrait)');
  const coarse = useMediaQuery('(pointer: coarse)');
  const scored = game.scoreMode !== 'none';
  const showPad = game.controls.includes('dpad') && coarse;
  const fullscreenSupported = canFullscreen();

  const showToast = useCallback((text: string, tone: Toast['tone'] = 'info') => {
    const id = Date.now();
    setToast({ id, text, tone });
    window.setTimeout(() => setToast((t) => (t?.id === id ? null : t)), 3200);
  }, []);

  // 1. Start a server session when a guest identity exists; otherwise play without saving scores.
  const startSession = useCallback(async () => {
    if (player) {
      try {
        const s = await api.post<SessionStart>('/api/sessions', { slug: game.slug });
        setSession({ id: s.sessionId, nonce: s.nonce });
        if (s.personalBest && !game.scoreVariants.length) setBest(s.personalBest.score);
        return;
      } catch {
        showToast('Playing offline — scores may not be saved.', 'warn');
      }
    }
    setSession({ id: null, nonce: randomNonce() });
  }, [player, game.slug, showToast]);

  useEffect(() => {
    if (playerLoading) return;
    void startSession();
    // Intentionally only once per mount / player identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playerLoading, !!player]);

  const sessionRef = useRef(session);
  sessionRef.current = session;
  // Latest bridge (its post() closes over the current nonce/session); read via ref inside handlers.
  const bridgeRef = useRef<ReturnType<typeof useGameBridge> | null>(null);
  const postToGame: ReturnType<typeof useGameBridge>['post'] = (type, payload) => bridgeRef.current?.post(type, payload) ?? false;

  // End the session when leaving the player.
  useEffect(
    () => () => {
      const s = sessionRef.current;
      if (s?.id) {
        fetch(`/api/sessions/${s.id}/end`, {
          method: 'POST',
          keepalive: true,
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ nonce: s.nonce }),
        }).catch(() => {});
      }
    },
    [],
  );

  const onMessage = useCallback(
    async (msg: GameMessage) => {
      const s = sessionRef.current;
      switch (msg.type) {
        case 'CB_READY':
          setLoaded(true);
          break;
        case 'CB_SCORE_SUBMIT': {
          const value = Math.round(msg.payload.score);
          setScore(value);
          if (!scored) return;
          if (!s?.id) {
            postToGame('CB_SCORE_ACK', { accepted: false, message: 'Add your name to save scores.' });
            showToast('Add your name to save your next score!', 'info');
            return;
          }
          try {
            const r = await api.post<ScoreResult>(`/api/sessions/${s.id}/score`, { nonce: s.nonce, score: value, variant: msg.payload.variant });
            setBest(r.personalBest);
            setBestLabel(r.variantLabel);
            postToGame('CB_SCORE_ACK', { accepted: true, personalBest: r.personalBest, isNewBest: r.isNewBest, variant: r.variant });
            const where = r.variantLabel ? ` (${r.variantLabel})` : '';
            showToast(r.isNewBest ? `New personal best${where}! ${formatScore(r.score, game.scoreFormat)}` : `Score saved${where}`, r.isNewBest ? 'good' : 'info');
            if (r.isNewBest) burst(shellRef.current);
            invalidate('/api/leaderboard', '/api/home', '/api/guest/me/profile', '/api/challenges');
          } catch (err) {
            const message = errorMessage(err);
            postToGame('CB_SCORE_ACK', { accepted: false, message });
            showToast(`Score not saved: ${message}`, 'warn');
          }
          break;
        }
        case 'CB_GAME_COMPLETE':
          if (s?.id) {
            api.post(`/api/sessions/${s.id}/complete`, { nonce: s.nonce, score: msg.payload?.score }).then(
              () => invalidate('/api/challenges', '/api/home'),
              () => {},
            );
          }
          showToast('Nice game! 🎉', 'good');
          break;
        case 'CB_GAME_ERROR': {
          const message = msg.payload?.message || 'The game reported a problem.';
          if (s?.id) api.post(`/api/sessions/${s.id}/error`, { nonce: s.nonce, message }).catch(() => {});
          setFatal(message);
          break;
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scored, game.scoreFormat, showToast],
  );

  const initPayload = useMemo(
    () => ({
      gameId: game.id,
      player: player ? { nickname: player.nickname, avatar: player.avatar } : null,
      scoreMode: session?.id ? game.scoreMode : 'none',
      orientation: game.orientation,
      controls: game.controls,
      locale: navigator.language,
    }),
    [game, player, session?.id],
  );

  const bridge = useGameBridge({
    iframe: iframeRef,
    gamesOrigin,
    opaqueOrigin,
    nonce: session?.nonce ?? null,
    sessionId: session?.id ?? null,
    initPayload,
    onMessage,
  });
  bridgeRef.current = bridge;

  // Re-handshake when the session changes after the frame has loaded (e.g. name added mid-game).
  const frameLoaded = useRef(false);
  useEffect(() => {
    if (frameLoaded.current && session) bridge.sendInit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.nonce]);

  // Loading timeout → friendly error.
  useEffect(() => {
    if (loaded || fatal) return;
    const t = window.setTimeout(() => setFatal('The game is taking too long to load. Check your connection and try again.'), LOAD_TIMEOUT_MS);
    return () => window.clearTimeout(t);
  }, [loaded, fatal, frameKey]);

  // Pause when the tab is hidden; resume when visible.
  useEffect(() => {
    const onVis = () => bridge.post(document.hidden ? 'CB_PAUSE' : 'CB_RESUME');
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [bridge]);

  // Opened from a Play button: the page is already full screen — lock orientation for the game.
  // Leaving the player closes the full screen it opened.
  useEffect(() => holdFullscreenForPlayer(game.orientation), [game.orientation]);

  // Fullscreen tracking.
  useEffect(() => {
    const onChange = () => {
      const fs = docIsFullscreen();
      setIsFullscreen(fs);
      if (fs) setOfferFullscreen(false);
    };
    document.addEventListener('fullscreenchange', onChange);
    document.addEventListener('webkitfullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      document.removeEventListener('webkitfullscreenchange', onChange);
    };
  }, []);

  // Pause while the name sheet is open.
  useEffect(() => {
    if (askName) bridge.post('CB_PAUSE');
  }, [askName, bridge]);

  const toggleFullscreen = () => {
    if (isFullscreen) {
      exitGameFullscreen(true);
      return;
    }
    enterGameFullscreen(game.orientation);
    setOfferFullscreen(false);
  };

  const restart = () => {
    if (bridge.connected) {
      bridge.post('CB_RESTART');
      setScore(null);
      return;
    }
    reload();
  };

  const reload = () => {
    setFatal(null);
    setLoaded(false);
    setScore(null);
    frameLoaded.current = false;
    setFrameKey((k) => k + 1);
  };

  const needsRotate =
    !rotateDismissed && coarse && ((game.orientation === 'landscape' && portrait) || (game.orientation === 'portrait' && !portrait));

  const scoreBar = scored && (
    <div className="flex items-center gap-3 text-[14px] tabular-nums" aria-live="polite">
      <span>
        <span className="text-muted">{game.scoreLabel}: </span>
        <strong data-testid="current-score">{formatScore(score, game.scoreFormat)}</strong>
      </span>
      <span className="flex items-center gap-1">
        <Trophy size={14} className="text-gold" aria-hidden="true" />
        <span className="text-muted">{bestLabel ? `${bestLabel} best: ` : 'Best: '}</span>
        <strong data-testid="best-score">{formatScore(best, game.scoreFormat)}</strong>
      </span>
    </div>
  );

  return (
    <LazyMotion features={domAnimation}>
      <div ref={shellRef} className="game-shell flex flex-col overflow-hidden bg-cream" data-testid="game-shell">
        {/* Top bar */}
        <header className="flex h-12 flex-none items-center gap-1 border-b border-light-pink/70 bg-white px-1.5">
          <Link to="/games" className="btn btn-ghost min-h-11 flex-none px-2.5 text-[14px] text-berry" aria-label="Back to Games">
            <ArrowLeft size={20} aria-hidden="true" />
            <span className="hidden xs:inline">Games</span>
          </Link>
          <h1 className="min-w-0 flex-1 truncate text-center font-sans text-[15px] font-bold" title={game.name}>
            {game.name}
          </h1>
          <div className="hidden flex-none [@media(max-height:500px)]:block">{scoreBar}</div>
          <button type="button" className="icon-btn" onClick={restart} aria-label="Restart game">
            <RotateCcw size={19} aria-hidden="true" />
          </button>
          {fullscreenSupported && (
            <button type="button" className="icon-btn" onClick={toggleFullscreen} aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}>
              {isFullscreen ? <Minimize size={19} aria-hidden="true" /> : <Maximize size={19} aria-hidden="true" />}
            </button>
          )}
        </header>

        {/* Stage: game + optional on-screen controls */}
        <div className={cx('play-stage min-h-0 flex-1', showPad && 'has-pad')}>
          <div className="play-game relative min-h-0 min-w-0 bg-white">
            {session && gamesOrigin && (
              <iframe
                key={frameKey}
                ref={iframeRef}
                src={launchUrl}
                title={`${game.name} game`}
                className="absolute inset-0 h-full w-full border-0"
                sandbox={gameSandbox(launchUrl)}
                allow="autoplay"
                referrerPolicy="no-referrer"
                onLoad={() => {
                  frameLoaded.current = true;
                  setLoaded(true);
                  bridge.sendInit();
                }}
                data-testid="game-frame"
              />
            )}
            {!loaded && !fatal && <GameLoadingScreen name={game.name} />}
            {fatal && <GameErrorScreen message={fatal} onRetry={reload} />}
            {offerFullscreen && !fatal && (
              <div className="absolute inset-0 z-[25] flex flex-col items-center justify-center gap-3 bg-berry/45 p-6 text-center backdrop-blur-[2px]" role="dialog" aria-labelledby="fs-offer-title">
                <button
                  type="button"
                  className="btn btn-primary btn-lg anim-pop px-7 text-[17px]"
                  onClick={() => {
                    enterGameFullscreen(game.orientation);
                    setOfferFullscreen(false);
                  }}
                >
                  <Maximize size={20} aria-hidden="true" /> <span id="fs-offer-title">Tap to play full screen</span>
                </button>
                <button type="button" className="min-h-11 rounded-full px-4 text-[14px] font-semibold text-white underline-offset-4 hover:underline" onClick={() => setOfferFullscreen(false)}>
                  Play without full screen
                </button>
              </div>
            )}
            {needsRotate && !fatal && <RotateNotice want={game.orientation as 'landscape' | 'portrait'} onDismiss={() => setRotateDismissed(true)} />}

            <AnimatePresence>
              {toast && (
                <m.div
                  key={toast.id}
                  initial={{ opacity: 0, y: -12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -12 }}
                  className={cx(
                    'pointer-events-none absolute top-3 left-1/2 z-30 max-w-[90%] -translate-x-1/2 rounded-full px-4 py-2 text-center text-[14px] font-semibold shadow-card',
                    toast.tone === 'good' ? 'bg-strawberry-ink text-white' : toast.tone === 'warn' ? 'bg-berry text-white' : 'bg-white text-berry',
                  )}
                  role="status"
                >
                  {toast.text}
                </m.div>
              )}
            </AnimatePresence>
          </div>
          {showPad && (
            <>
              <div className="play-pad-left flex items-center justify-center p-2">
                <DirectionPad post={bridge.post} />
              </div>
              <div className="play-pad-right flex items-center justify-center p-2">
                <ActionButtons post={bridge.post} />
              </div>
            </>
          )}
        </div>

        {/* Bottom bar: score & personal best (hidden on short landscape screens, shown in the top bar instead) */}
        {(scored || !player) && (
          <footer className="flex min-h-11 flex-none items-center justify-between gap-2 border-t border-light-pink/70 bg-white px-3 [@media(max-height:500px)]:hidden">
            {scoreBar || <span className="text-[13px] text-muted">Just for fun</span>}
            {!player && scored && (
              <button type="button" className="btn btn-ghost min-h-10 px-2 text-[13px]" onClick={() => setAskName(true)}>
                <UserPlus size={16} aria-hidden="true" /> Save scores
              </button>
            )}
          </footer>
        )}
      </div>

      <ResponsiveModal
        open={askName}
        onClose={() => {
          setAskName(false);
          bridge.post('CB_RESUME');
        }}
        title="Save your scores"
        description="Pick a nickname — no account needed. Scores from your next round will be saved."
      >
        <PlayerNameForm
          idPrefix="play"
          submitLabel="Save & keep playing"
          onSaved={() => {
            setAskName(false);
            bridge.post('CB_RESUME');
          }}
        />
      </ResponsiveModal>
    </LazyMotion>
  );
}
