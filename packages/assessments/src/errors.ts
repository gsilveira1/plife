import type { ErrorCode } from '@personallife/contracts';

/**
 * Error of a domain rule. The API maps `code` to a Problem Details response.
 * The web app maps `code` to a user message.
 */
export class DomainError extends Error {
  override readonly name = 'DomainError';

  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}
