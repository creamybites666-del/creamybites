import { describe, expect, it } from 'vitest';
import { periodStart, dayKey } from '../src/services/time.js';
import { checkCasualScore } from '../src/services/scoreValidation.js';

describe('periodStart (Asia/Kolkata)', () => {
  const tz = 'Asia/Kolkata';
  // 2026-11-18 02:00 IST == 2026-11-17 20:30 UTC (a Wednesday in IST)
  const now = new Date('2026-11-17T20:30:00Z');

  it('daily starts at local midnight', () => {
    expect(periodStart('daily', tz, now)?.toISOString()).toBe('2026-11-17T18:30:00.000Z');
  });
  it('weekly starts on Monday local midnight', () => {
    expect(periodStart('weekly', tz, now)?.toISOString()).toBe('2026-11-15T18:30:00.000Z');
  });
  it('monthly starts on the 1st', () => {
    expect(periodStart('monthly', tz, now)?.toISOString()).toBe('2026-10-31T18:30:00.000Z');
  });
  it('all-time has no start', () => {
    expect(periodStart('all', tz, now)).toBeNull();
  });
  it('dayKey uses the local date', () => {
    expect(dayKey(now, tz)).toBe('2026-11-18');
  });
});

describe('checkCasualScore', () => {
  const started = new Date('2026-01-01T00:00:00Z');
  const at = (s: number) => new Date(started.getTime() + s * 1000);
  const session = { startedAt: started, scoreSubmissions: 0, lastScoreAt: null };
  const game = { scoreOrder: 'desc', limits: { maxScore: 1000, minSessionSeconds: 5, maxScorePerSecond: 10 } };

  it('accepts plausible scores', () => {
    expect(checkCasualScore(game, session, 200, at(30)).ok).toBe(true);
  });
  it('rejects non-integers and negatives', () => {
    expect(checkCasualScore(game, session, 1.5, at(30)).ok).toBe(false);
    expect(checkCasualScore(game, session, -1, at(30)).ok).toBe(false);
  });
  it('enforces max, minimum duration and rate', () => {
    expect(checkCasualScore(game, session, 1001, at(500)).ok).toBe(false);
    expect(checkCasualScore(game, session, 10, at(2)).ok).toBe(false);
    expect(checkCasualScore(game, session, 500, at(10)).ok).toBe(false);
  });
  it('throttles rapid submissions', () => {
    expect(checkCasualScore(game, { ...session, lastScoreAt: at(29) }, 100, at(30)).ok).toBe(false);
  });
  it('rejects impossible times for ascending games', () => {
    const timed = { scoreOrder: 'asc', limits: {} };
    expect(checkCasualScore(timed, session, 20_000, at(30)).ok).toBe(true);
    expect(checkCasualScore(timed, session, 120_000, at(30)).ok).toBe(false);
  });
});
