import { z } from 'zod';

/**
 * Creamy Bites ⇄ game postMessage protocol, version 1.
 * See docs/game-integration-guide.md for the full specification.
 */
export const PROTOCOL_VERSION = 1 as const;

export type ParentMessageType = 'CB_INIT' | 'CB_PAUSE' | 'CB_RESUME' | 'CB_RESTART' | 'CB_INPUT' | 'CB_SCORE_ACK';
export type GameMessageType = 'CB_READY' | 'CB_SCORE_SUBMIT' | 'CB_GAME_COMPLETE' | 'CB_GAME_ERROR';

const envelope = {
  cb: z.literal(PROTOCOL_VERSION),
  sessionId: z.string().max(64).nullable().optional(),
  nonce: z.string().min(16).max(128),
};

const finiteScore = z.number().finite().min(0).max(1e12);

export const GameMessageSchema = z.discriminatedUnion('type', [
  z.object({ ...envelope, type: z.literal('CB_READY'), payload: z.object({}).passthrough().optional() }),
  z.object({
    ...envelope,
    type: z.literal('CB_SCORE_SUBMIT'),
    payload: z.object({ score: finiteScore, variant: z.string().max(40).optional() }).passthrough(),
  }),
  z.object({ ...envelope, type: z.literal('CB_GAME_COMPLETE'), payload: z.object({ score: finiteScore.optional() }).passthrough().optional() }),
  z.object({ ...envelope, type: z.literal('CB_GAME_ERROR'), payload: z.object({ message: z.string().max(300).default('') }).passthrough().optional() }),
]);

export type GameMessage = z.infer<typeof GameMessageSchema>;

export interface BridgeExpectation {
  /** Exact origin of the isolated game host, e.g. https://games.example.com */
  origin: string;
  /** The iframe's contentWindow; messages from any other window are ignored. */
  source: MessageEventSource | null;
  nonce: string;
  sessionId: string | null;
}

export type ValidationResult = { ok: true; message: GameMessage } | { ok: false; reason: string };

/** Validates an incoming MessageEvent against the active game session. Never trusts the payload. */
export function validateGameMessage(event: Pick<MessageEvent, 'origin' | 'source' | 'data'>, expected: BridgeExpectation): ValidationResult {
  if (event.origin !== expected.origin) return { ok: false, reason: 'origin' };
  if (!expected.source || event.source !== expected.source) return { ok: false, reason: 'source' };
  const data = event.data as unknown;
  if (!data || typeof data !== 'object') return { ok: false, reason: 'shape' };
  if ((data as { cb?: unknown }).cb !== PROTOCOL_VERSION) return { ok: false, reason: 'version' };
  const parsed = GameMessageSchema.safeParse(data);
  if (!parsed.success) return { ok: false, reason: 'schema' };
  if (parsed.data.nonce !== expected.nonce) return { ok: false, reason: 'nonce' };
  if ((parsed.data.sessionId ?? null) !== expected.sessionId) return { ok: false, reason: 'session' };
  return { ok: true, message: parsed.data };
}

export function parentMessage(type: ParentMessageType, ctx: { nonce: string; sessionId: string | null }, payload: Record<string, unknown> = {}) {
  return { cb: PROTOCOL_VERSION, type, sessionId: ctx.sessionId, nonce: ctx.nonce, payload };
}

/** Cryptographically random nonce for guest (no-session) play. */
export function randomNonce(bytes = 24) {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return btoa(String.fromCharCode(...arr)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Sandbox attributes for a game frame. Games on their own origin keep `allow-same-origin` (they get
 * their own storage, and can't reach Creamy Bites because the origin differs). Games served from the
 * Creamy Bites domain itself run WITHOUT it, in a unique opaque origin.
 */
export function gameSandbox(launchUrl: string) {
  return isSameOriginGame(launchUrl) ? 'allow-scripts allow-pointer-lock' : 'allow-scripts allow-same-origin allow-pointer-lock';
}

export function isSameOriginGame(launchUrl: string) {
  return typeof window !== 'undefined' && originOf(launchUrl) === window.location.origin;
}

export function originOf(url: string) {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}
