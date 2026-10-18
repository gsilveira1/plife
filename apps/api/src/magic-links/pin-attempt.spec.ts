import { describe, expect, it } from 'vitest';
import { PIN_LOCK_POLICY } from '../common/attempt-lock';
import {
  firstNameOf,
  pinInvalidError,
  pinLockStateOf,
  pinLockedError,
  remainingPinAttempts,
  startsPinLock,
} from './pin-attempt';

const NOW = new Date('2026-10-18T12:00:00.000Z');
const seconds = (n: number) => new Date(NOW.getTime() + n * 1000);

describe('pinLockStateOf', () => {
  it('reads the attempt counter and the lock time of the client row', () => {
    const lockedUntil = seconds(60);
    expect(pinLockStateOf({ pinFailedAttempts: 3, pinLockedUntil: lockedUntil })).toEqual({
      failedAttempts: 3,
      lockedUntil,
    });
    expect(pinLockStateOf({ pinFailedAttempts: 0, pinLockedUntil: null })).toEqual({
      failedAttempts: 0,
      lockedUntil: null,
    });
  });
});

describe('startsPinLock (RN15)', () => {
  it('is false when the reserved attempt has no lock time', () => {
    expect(startsPinLock({ failedAttempts: 4, lockedUntil: null }, NOW)).toBe(false);
  });

  it('is true when the lock time is in the future', () => {
    expect(startsPinLock({ failedAttempts: 5, lockedUntil: seconds(900) }, NOW)).toBe(true);
  });

  it('is false when the lock time is now or in the past', () => {
    expect(startsPinLock({ failedAttempts: 5, lockedUntil: NOW }, NOW)).toBe(false);
    expect(startsPinLock({ failedAttempts: 5, lockedUntil: seconds(-1) }, NOW)).toBe(false);
  });
});

describe('remainingPinAttempts', () => {
  it('counts down from the policy limit and never goes below 0', () => {
    expect(PIN_LOCK_POLICY.maxFailures).toBe(5);
    expect(remainingPinAttempts(1)).toBe(4);
    expect(remainingPinAttempts(4)).toBe(1);
    expect(remainingPinAttempts(5)).toBe(0);
    expect(remainingPinAttempts(7)).toBe(0);
  });
});

describe('pinLockedError', () => {
  it('is a 429 PIN_LOCKED with the seconds until the end of the lock', () => {
    const error = pinLockedError(seconds(90.2), NOW);
    expect(error.code).toBe('PIN_LOCKED');
    expect(error.status).toBe(429);
    expect(error.message).toBe('Too many wrong PINs. Try again later.');
    expect(error.extensions).toEqual({ retryAfterSeconds: 91 });
  });

  it('gives 0 seconds when there is no lock or the lock ended', () => {
    expect(pinLockedError(null, NOW).extensions).toEqual({ retryAfterSeconds: 0 });
    expect(pinLockedError(seconds(-5), NOW).extensions).toEqual({ retryAfterSeconds: 0 });
  });
});

describe('pinInvalidError', () => {
  it('is a 401 PIN_INVALID with the attempts that remain', () => {
    const error = pinInvalidError(2);
    expect(error.code).toBe('PIN_INVALID');
    expect(error.status).toBe(401);
    expect(error.message).toBe('PIN is invalid');
    expect(error.extensions).toEqual({ remainingAttempts: 3 });
  });
});

describe('firstNameOf', () => {
  it('gives the first word of the trimmed name', () => {
    expect(firstNameOf('  Ana   Maria Souza ')).toBe('Ana');
    expect(firstNameOf('Bruno')).toBe('Bruno');
  });

  it('gives an empty text for a blank name', () => {
    expect(firstNameOf('   ')).toBe('');
  });
});
