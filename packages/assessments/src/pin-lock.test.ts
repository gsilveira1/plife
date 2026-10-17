import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  isPinLocked,
  PIN_LOCK_MINUTES,
  PIN_MAX_ATTEMPTS,
  registerPinFailure,
  resetPinFailures,
} from './pin-lock.js';
import type { PinLockState } from './pin-lock.js';

const t0 = new Date('2026-10-17T12:00:00Z');
const minutes = (n: number) => new Date(t0.getTime() + n * 60_000);

describe('pin lock policy (RN15)', () => {
  it('exposes the constants of the rule', () => {
    expect(PIN_MAX_ATTEMPTS).toBe(5);
    expect(PIN_LOCK_MINUTES).toBe(15);
  });

  it('starts unlocked', () => {
    const state = resetPinFailures();
    expect(state).toEqual({ failedAttempts: 0, lockedUntil: null });
    expect(isPinLocked(state, t0)).toBe(false);
  });

  it('locks on the fifth failure and reports the transition once', () => {
    let state = resetPinFailures();
    for (let i = 1; i <= 4; i += 1) {
      const r = registerPinFailure(state, t0);
      state = r.state;
      expect(r.justLocked).toBe(false);
      expect(state.failedAttempts).toBe(i);
      expect(isPinLocked(state, t0)).toBe(false);
    }
    const fifth = registerPinFailure(state, t0);
    expect(fifth.justLocked).toBe(true);
    expect(fifth.state.failedAttempts).toBe(5);
    expect(fifth.state.lockedUntil).toEqual(minutes(15));
    expect(isPinLocked(fifth.state, t0)).toBe(true);
    expect(isPinLocked(fifth.state, minutes(14))).toBe(true);
  });

  it('releases the lock after 15 minutes', () => {
    const locked = { failedAttempts: 5, lockedUntil: minutes(15) };
    expect(isPinLocked(locked, minutes(15))).toBe(false);
    expect(isPinLocked(locked, minutes(16))).toBe(false);
  });

  it('does not extend a lock that is in force', () => {
    const locked = { failedAttempts: 5, lockedUntil: minutes(15) };
    const r = registerPinFailure(locked, minutes(10));
    expect(r.state).toEqual(locked);
    expect(r.justLocked).toBe(false);
  });

  it('starts a new count after an expired lock', () => {
    const expired = { failedAttempts: 5, lockedUntil: minutes(15) };
    const r = registerPinFailure(expired, minutes(20));
    expect(r.state).toEqual({ failedAttempts: 1, lockedUntil: null });
    expect(r.justLocked).toBe(false);
  });

  it('resets the count after a correct PIN', () => {
    expect(resetPinFailures()).toEqual({ failedAttempts: 0, lockedUntil: null });
  });

  it('accepts a lock stored as an ISO string', () => {
    const stored = { failedAttempts: 5, lockedUntil: minutes(15).toISOString() };
    expect(isPinLocked(stored, minutes(1))).toBe(true);
    expect(isPinLocked(stored, minutes(15))).toBe(false);
  });

  it('rejects an invalid stored lock', () => {
    expect(() => isPinLocked({ failedAttempts: 5, lockedUntil: 'garbage' }, t0)).toThrow(
      RangeError,
    );
  });

  it('rejects an invalid clock', () => {
    expect(() => isPinLocked(resetPinFailures(), new Date(Number.NaN))).toThrow(RangeError);
    expect(() => registerPinFailure(resetPinFailures(), new Date(Number.NaN))).toThrow(RangeError);
  });

  it('property: any lock releases exactly 15 minutes after the failure that caused it', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 4 }),
        fc.date({ min: new Date('2000-01-01'), max: new Date('2100-01-01'), noInvalidDate: true }),
        (prior, now) => {
          let state: PinLockState = { failedAttempts: prior, lockedUntil: null };
          let r = registerPinFailure(state, now);
          state = r.state;
          while (!isPinLocked(state, now)) {
            r = registerPinFailure(state, now);
            state = r.state;
          }
          expect(r.justLocked).toBe(true);
          const release = new Date(now.getTime() + PIN_LOCK_MINUTES * 60_000);
          expect(isPinLocked(state, new Date(release.getTime() - 1))).toBe(true);
          expect(isPinLocked(state, release)).toBe(false);
        },
      ),
    );
  });
});
