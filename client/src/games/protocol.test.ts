import { describe, expect, it } from 'vitest';
import { parentMessage, randomNonce, validateGameMessage } from './protocol';

const source = {} as MessageEventSource;
const other = {} as MessageEventSource;
const nonce = 'n'.repeat(32);
const expected = { origin: 'https://games.example.com', source, nonce, sessionId: 'abc' };
const msg = (data: unknown, overrides: Partial<{ origin: string; source: MessageEventSource }> = {}) => ({
  origin: overrides.origin ?? expected.origin,
  source: overrides.source ?? source,
  data,
});
const good = { cb: 1, type: 'CB_SCORE_SUBMIT', sessionId: 'abc', nonce, payload: { score: 42 } };

describe('validateGameMessage', () => {
  it('accepts a well-formed message from the active game', () => {
    const r = validateGameMessage(msg(good), expected);
    expect(r.ok).toBe(true);
  });
  it('rejects the wrong origin', () => {
    expect(validateGameMessage(msg(good, { origin: 'https://evil.example' }), expected)).toEqual({ ok: false, reason: 'origin' });
  });
  it('rejects messages from other windows', () => {
    expect(validateGameMessage(msg(good, { source: other }), expected)).toEqual({ ok: false, reason: 'source' });
  });
  it('rejects a wrong nonce, session or protocol version', () => {
    expect(validateGameMessage(msg({ ...good, nonce: 'x'.repeat(32) }), expected).ok).toBe(false);
    expect(validateGameMessage(msg({ ...good, sessionId: 'other' }), expected).ok).toBe(false);
    expect(validateGameMessage(msg({ ...good, cb: 2 }), expected)).toEqual({ ok: false, reason: 'version' });
  });
  it('rejects unknown types and invalid payloads', () => {
    expect(validateGameMessage(msg({ ...good, type: 'CB_HACK' }), expected).ok).toBe(false);
    expect(validateGameMessage(msg({ ...good, payload: { score: 'lots' } }), expected).ok).toBe(false);
    expect(validateGameMessage(msg({ ...good, payload: { score: Number.POSITIVE_INFINITY } }), expected).ok).toBe(false);
    expect(validateGameMessage(msg('CB_SCORE_SUBMIT'), expected).ok).toBe(false);
  });
});

describe('parentMessage', () => {
  it('builds a versioned envelope', () => {
    expect(parentMessage('CB_PAUSE', { nonce, sessionId: null })).toEqual({ cb: 1, type: 'CB_PAUSE', sessionId: null, nonce, payload: {} });
  });
  it('generates url-safe random nonces', () => {
    const a = randomNonce();
    expect(a).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(randomNonce()).not.toBe(a);
  });
});
