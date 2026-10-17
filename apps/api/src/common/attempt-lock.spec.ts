import { describe, expect, it } from 'vitest';
import {
  LOGIN_LOCK_POLICY,
  PIN_LOCK_POLICY,
  isLocked,
  registerFailure,
  registerSuccess,
  retryAfterSeconds,
} from './attempt-lock';

const t0 = new Date('2026-10-17T10:00:00.000Z');
const minutes = (n: number) => new Date(t0.getTime() + n * 60_000);

describe('attempt lock (RN15 and login lockout)', () => {
  it('locks the PIN after 5 failures for 15 minutes', () => {
    let state = registerSuccess();
    for (let i = 1; i <= 4; i += 1) {
      state = registerFailure(state, t0, PIN_LOCK_POLICY);
      expect(state.failedAttempts).toBe(i);
      expect(isLocked(state, t0)).toBe(false);
    }
    state = registerFailure(state, t0, PIN_LOCK_POLICY);
    expect(state.failedAttempts).toBe(5);
    expect(state.lockedUntil).toEqual(minutes(15));
    expect(isLocked(state, minutes(14))).toBe(true);
    expect(isLocked(state, minutes(15))).toBe(false);
  });

  it('locks the login after 10 failures', () => {
    let state = registerSuccess();
    for (let i = 0; i < 9; i += 1) state = registerFailure(state, t0, LOGIN_LOCK_POLICY);
    expect(isLocked(state, t0)).toBe(false);
    state = registerFailure(state, t0, LOGIN_LOCK_POLICY);
    expect(isLocked(state, t0)).toBe(true);
    expect(retryAfterSeconds(state, minutes(10))).toBe(300);
  });

  it('ignores a failure while locked', () => {
    const locked = { failedAttempts: 5, lockedUntil: minutes(15) };
    expect(registerFailure(locked, minutes(1), PIN_LOCK_POLICY)).toBe(locked);
  });

  it('restarts the count after the lock expires', () => {
    const expired = { failedAttempts: 5, lockedUntil: minutes(15) };
    const next = registerFailure(expired, minutes(16), PIN_LOCK_POLICY);
    expect(next).toEqual({ failedAttempts: 1, lockedUntil: null });
  });

  it('resets on success', () => {
    expect(registerSuccess()).toEqual({ failedAttempts: 0, lockedUntil: null });
    expect(retryAfterSeconds(registerSuccess(), t0)).toBe(0);
  });
});
