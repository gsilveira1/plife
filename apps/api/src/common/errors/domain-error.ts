import type { ErrorCode } from '@personallife/contracts';

/** Error codes of the API: `ErrorCode` from contracts. */
export type ApiErrorCode = ErrorCode;

/**
 * Base class of the business errors. The `ProblemDetailsFilter` maps it to RFC 9457.
 * `extensions` are extra members of the problem document (for example `retryAfterSeconds`).
 */
export class DomainError extends Error {
  constructor(
    readonly code: ApiErrorCode,
    readonly status: number,
    message: string,
    readonly extensions: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'DomainError';
  }
}

export class NotFoundError extends DomainError {
  constructor(message = 'Resource not found') {
    super('NOT_FOUND', 404, message);
  }
}

export class ForbiddenError extends DomainError {
  constructor(
    message = 'Forbidden',
    code: ApiErrorCode = 'FORBIDDEN',
    extensions: Record<string, unknown> = {},
  ) {
    super(code, 403, message, extensions);
  }
}

export class UnauthenticatedError extends DomainError {
  constructor(message = 'Authentication required', code: ApiErrorCode = 'UNAUTHENTICATED') {
    super(code, 401, message);
  }
}

export class ConflictError extends DomainError {
  constructor(message = 'Conflict', code: ApiErrorCode = 'CONFLICT') {
    super(code, 409, message);
  }
}

export class ValidationError extends DomainError {
  constructor(message: string, errors: { path: string; message: string }[] = []) {
    super('VALIDATION_FAILED', 400, message, { errors });
  }
}

/**
 * Patch 2: `MEDIA_ENABLED=false` (preview apps without S3 and without the media worker). The media routes
 * and the storage port answer 503 `MEDIA_DISABLED`.
 */
export class MediaDisabledError extends DomainError {
  constructor(message = 'Media is disabled in this environment') {
    super('MEDIA_DISABLED', 503, message);
  }
}
