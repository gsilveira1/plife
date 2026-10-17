import { SetMetadata } from '@nestjs/common';

export const SKIP_IDEMPOTENCY_KEY = 'personallife:skip-idempotency';

/**
 * Marks a route whose response holds a secret (a magic link URL). The idempotency interceptor ignores the
 * `Idempotency-Key` header on this route: it never stores the response and never replays it (S3/A7).
 */
export const SkipIdempotency = () => SetMetadata(SKIP_IDEMPOTENCY_KEY, true);
