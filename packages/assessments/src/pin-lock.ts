/** RN15: after this number of wrong PINs the links of the client lock. */
export const PIN_MAX_ATTEMPTS = 5;
/** RN15: duration of the lock. */
export const PIN_LOCK_MINUTES = 15;

export interface PinLockState {
  failedAttempts: number;
  /** End of the lock. Null when there is no lock. A string is an ISO date-time from storage. */
  lockedUntil: Date | string | null;
}

export interface PinFailureResult {
  state: PinLockState;
  /** True only on the failure that started the lock. The API notifies the trainer on this event. */
  justLocked: boolean;
}

function assertClock(now: Date): void {
  if (Number.isNaN(now.getTime())) {
    throw new RangeError('pin lock: now is not a valid date');
  }
}

function lockEnd(state: PinLockState): number | null {
  if (state.lockedUntil === null) {
    return null;
  }
  const end = state.lockedUntil instanceof Date ? state.lockedUntil : new Date(state.lockedUntil);
  if (Number.isNaN(end.getTime())) {
    throw new RangeError(`pin lock: lockedUntil is not a valid date: ${String(state.lockedUntil)}`);
  }
  return end.getTime();
}

/** True while the lock is in force. The lock ends at `lockedUntil` (inclusive release). */
export function isPinLocked(state: PinLockState, now: Date): boolean {
  assertClock(now);
  const end = lockEnd(state);
  return end !== null && now.getTime() < end;
}

/** Record one wrong PIN. Returns the new state and tells if this failure started the lock. */
export function registerPinFailure(state: PinLockState, now: Date): PinFailureResult {
  assertClock(now);
  if (isPinLocked(state, now)) {
    return { state, justLocked: false };
  }
  const expiredLock = lockEnd(state) !== null;
  const failedAttempts = expiredLock ? 1 : state.failedAttempts + 1;
  if (failedAttempts >= PIN_MAX_ATTEMPTS) {
    const lockedUntil = new Date(now.getTime() + PIN_LOCK_MINUTES * 60_000);
    return { state: { failedAttempts, lockedUntil }, justLocked: true };
  }
  return { state: { failedAttempts, lockedUntil: null }, justLocked: false };
}

/** State after a correct PIN or after the trainer resets the PIN. */
export function resetPinFailures(): PinLockState {
  return { failedAttempts: 0, lockedUntil: null };
}
