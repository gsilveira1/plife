import { retryAfterSeconds } from '../common/attempt-lock';
import { DomainError } from '../common/errors/domain-error';

/** `429 ACCOUNT_LOCKED` with `retryAfterSeconds` (the filter also sets `Retry-After`). Login and MFA use it. */
export function accountLockedError(lockedUntil: Date | null, now: Date): DomainError {
  return new DomainError('ACCOUNT_LOCKED', 429, 'Account locked after repeated failures', {
    retryAfterSeconds: retryAfterSeconds({ failedAttempts: 0, lockedUntil }, now),
  });
}
