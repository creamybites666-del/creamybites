export const MAX_SUBMISSIONS_PER_SESSION = 50;
export const MIN_SECONDS_BETWEEN_SUBMISSIONS = 2;

export type ScoreCheck = { ok: true } | { ok: false; reason: string };

interface SessionLike {
  startedAt: Date;
  scoreSubmissions: number;
  lastScoreAt?: Date | null;
}

/**
 * Plausibility checks for client-reported ("casual") scores. These reduce casual tampering but
 * cannot prove a score is genuine, so the result is always stored with verification = "casual".
 */
interface ScoreLimits {
  maxScore?: number | null;
  minSessionSeconds?: number | null;
  maxScorePerSecond?: number | null;
}

export function checkCasualScore(game: { limits?: ScoreLimits | null; scoreOrder?: string | null }, session: SessionLike, value: number, now = new Date()): ScoreCheck {
  if (!Number.isFinite(value) || !Number.isInteger(value)) return { ok: false, reason: 'Score must be a whole number.' };
  if (value < 0 || value > 1_000_000_000_000) return { ok: false, reason: 'Score is out of range.' };
  if (session.scoreSubmissions >= MAX_SUBMISSIONS_PER_SESSION) {
    return { ok: false, reason: 'Too many score submissions for this session.' };
  }
  if (session.lastScoreAt && now.getTime() - session.lastScoreAt.getTime() < MIN_SECONDS_BETWEEN_SUBMISSIONS * 1000) {
    return { ok: false, reason: 'Scores are being submitted too quickly.' };
  }
  const elapsed = Math.max((now.getTime() - session.startedAt.getTime()) / 1000, 0);
  const limits: ScoreLimits = game.limits ?? {};
  if (limits.minSessionSeconds && elapsed < limits.minSessionSeconds) {
    return { ok: false, reason: 'Score submitted too soon after starting.' };
  }
  if (limits.maxScore != null && limits.maxScore > 0 && value > limits.maxScore) {
    return { ok: false, reason: 'Score exceeds the maximum for this game.' };
  }
  if (game.scoreOrder !== 'asc' && limits.maxScorePerSecond != null && limits.maxScorePerSecond > 0) {
    if (value > limits.maxScorePerSecond * Math.max(elapsed, 1)) {
      return { ok: false, reason: 'Score is not plausible for the time played.' };
    }
  }
  if (game.scoreOrder === 'asc') {
    // For time-based games the reported time (ms) cannot be shorter than the real session.
    if (value < 1) return { ok: false, reason: 'Time must be greater than zero.' };
    if (value > elapsed * 1000 + 5_000) {
      // Longer than the session is allowed only within a small clock tolerance.
      return { ok: false, reason: 'Reported time is longer than the session.' };
    }
  }
  return { ok: true };
}

/**
 * Server-side validators for games whose scores can genuinely be verified (e.g. by replaying an
 * input log or checking a signed result from a game-specific backend). A game may only use
 * scoreMode "server" when a validator is registered for its slug.
 */
export interface ServerScoreValidator {
  (input: { gameSlug: string; sessionId: string; startedAt: Date; proof: unknown }): Promise<
    { valid: true; value: number } | { valid: false; reason: string }
  >;
}

const serverValidators = new Map<string, ServerScoreValidator>();

export function registerServerValidator(slug: string, validator: ServerScoreValidator) {
  serverValidators.set(slug, validator);
}

export function getServerValidator(slug: string) {
  return serverValidators.get(slug) ?? null;
}

export function hasServerValidator(slug: string) {
  return serverValidators.has(slug);
}
