/**
 * Pure rules of the failure lock (section 7.5 and RN15), shared by the user login (10 failures) and the
 * client PIN (5 failures). Both lock for 15 minutes. The services apply these rules with an atomic SQL update.
 */
export interface LockPolicy {
  maxFailures: number;
  lockMs: number;
}

export interface LockState {
  failedAttempts: number;
  lockedUntil: Date | null;
}

export const LOGIN_LOCK_POLICY: LockPolicy = { maxFailures: 10, lockMs: 15 * 60 * 1000 };
export const PIN_LOCK_POLICY: LockPolicy = { maxFailures: 5, lockMs: 15 * 60 * 1000 };

export function isLocked(state: LockState, now: Date): boolean {
  return state.lockedUntil !== null && state.lockedUntil.getTime() > now.getTime();
}

/** State after one more failure. An expired lock restarts the count. The lock starts at `maxFailures`. */
export function registerFailure(state: LockState, now: Date, policy: LockPolicy): LockState {
  if (isLocked(state, now)) return state;
  const expiredLock = state.lockedUntil !== null;
  const failedAttempts = expiredLock ? 1 : state.failedAttempts + 1;
  const lockedUntil =
    failedAttempts >= policy.maxFailures ? new Date(now.getTime() + policy.lockMs) : null;
  return { failedAttempts, lockedUntil };
}

export function registerSuccess(): LockState {
  return { failedAttempts: 0, lockedUntil: null };
}

export function retryAfterSeconds(state: LockState, now: Date): number {
  if (!isLocked(state, now)) return 0;
  return Math.ceil((state.lockedUntil!.getTime() - now.getTime()) / 1000);
}
