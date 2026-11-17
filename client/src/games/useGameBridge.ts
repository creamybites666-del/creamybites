import { useCallback, useEffect, useRef, useState } from 'react';
import { parentMessage, validateGameMessage, type GameMessage, type ParentMessageType } from './protocol';

interface Options {
  iframe: React.RefObject<HTMLIFrameElement | null>;
  gamesOrigin: string | null;
  /** Game runs in an opaque-origin sandbox on the app's own domain (its messages arrive with origin "null"). */
  opaqueOrigin?: boolean;
  nonce: string | null;
  sessionId: string | null;
  initPayload: Record<string, unknown>;
  onMessage: (msg: GameMessage) => void;
}

/**
 * Connects the Creamy Bites player to a sandboxed game iframe.
 * Sends CB_INIT (re-sent until the game answers CB_READY) and validates every incoming message
 * (exact origin, iframe source, protocol version, nonce, session and schema).
 */
export function useGameBridge({ iframe, gamesOrigin, opaqueOrigin = false, nonce, sessionId, initPayload, onMessage }: Options) {
  const [connected, setConnected] = useState(false);
  const onMessageRef = useRef(onMessage);
  onMessageRef.current = onMessage;
  const initRef = useRef(initPayload);
  initRef.current = initPayload;
  const timer = useRef<number | null>(null);

  const post = useCallback(
    (type: ParentMessageType, payload: Record<string, unknown> = {}) => {
      const win = iframe.current?.contentWindow;
      if (!win || !gamesOrigin || !nonce) return false;
      // Exact target origin (dropped if the frame navigated elsewhere). An opaque-origin frame can only
      // be addressed with "*"; we still post only to our own iframe's window.
      win.postMessage(parentMessage(type, { nonce, sessionId }, payload), opaqueOrigin ? '*' : gamesOrigin);
      return true;
    },
    [iframe, gamesOrigin, opaqueOrigin, nonce, sessionId],
  );

  const stopInit = () => {
    if (timer.current !== null) window.clearInterval(timer.current);
    timer.current = null;
  };

  /** Call on every iframe `load` event (and whenever the session/nonce changes). */
  const sendInit = useCallback(() => {
    stopInit();
    setConnected(false);
    let tries = 0;
    const send = () => {
      tries += 1;
      post('CB_INIT', initRef.current);
      if (tries >= 20) stopInit();
    };
    send();
    timer.current = window.setInterval(send, 500);
  }, [post]);

  useEffect(() => {
    if (!gamesOrigin || !nonce) return;
    const handler = (event: MessageEvent) => {
      const result = validateGameMessage(event, {
        origin: opaqueOrigin ? 'null' : gamesOrigin,
        source: iframe.current?.contentWindow ?? null,
        nonce,
        sessionId,
      });
      if (!result.ok) return;
      if (result.message.type === 'CB_READY') {
        stopInit();
        setConnected(true);
      }
      onMessageRef.current(result.message);
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [gamesOrigin, opaqueOrigin, nonce, sessionId, iframe]);

  useEffect(() => stopInit, []);

  return { connected, post, sendInit };
}
