import { PIN_LOCK_POLICY, isLocked, retryAfterSeconds } from '../common/attempt-lock';
import type { LockState } from '../common/attempt-lock';
import { DomainError } from '../common/errors/domain-error';

/**
 * Pure rules of the PIN check of `MagicLinksService.unlock` (RN14 and RN15). The service applies the
 * attempt counter and the lock with an atomic SQL update. These functions only read the result.
 */

/** The lock state of the PIN, read from the columns of the client row. */
export function pinLockStateOf(client: {
  pinFailedAttempts: number;
  pinLockedUntil: Date | null;
}): LockState {
  return { failedAttempts: client.pinFailedAttempts, lockedUntil: client.pinLockedUntil };
}

/** True when the reserved attempt started a lock (the fifth wrong PIN). */
export function startsPinLock(reserved: LockState, now: Date): boolean {
  return reserved.lockedUntil !== null && isLocked(reserved, now);
}

/** The number of wrong PINs that the client can still send before the lock. Never below 0. */
export function remainingPinAttempts(failedAttempts: number): number {
  return Math.max(0, PIN_LOCK_POLICY.maxFailures - failedAttempts);
}

/** 429 `PIN_LOCKED` with the seconds until the end of the lock. */
export function pinLockedError(lockedUntil: Date | null, now: Date): DomainError {
  return new DomainError('PIN_LOCKED', 429, 'Too many wrong PINs. Try again later.', {
    retryAfterSeconds: retryAfterSeconds({ failedAttempts: 0, lockedUntil }, now),
  });
}

/** 401 `PIN_INVALID` with the number of attempts that remain. */
export function pinInvalidError(failedAttempts: number): DomainError {
  return new DomainError('PIN_INVALID', 401, 'PIN is invalid', {
    remainingAttempts: remainingPinAttempts(failedAttempts),
  });
}

/** The first word of the client name, for the greeting of the client page. */
export function firstNameOf(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}
