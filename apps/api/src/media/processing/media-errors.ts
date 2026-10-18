import type { MediaFailReason } from '@personallife/contracts';
import { toMediaFailReason } from '@personallife/contracts';

/**
 * A permanent failure of one media item: the file is bad, or a step ran out of time or memory. The worker
 * writes FAILED with the reason, and the job completes (no retry: a retry gives the same result).
 * The message must not contain personal data; the logs keep only the reason and the step.
 */
export class MediaProcessingError extends Error {
  override readonly name = 'MediaProcessingError';

  constructor(
    readonly reason: MediaFailReason,
    readonly step: string,
    options?: { cause?: unknown },
  ) {
    super(`media processing failed at ${step}: ${reason}`, options);
  }
}

/** The `failReason` code of an error: the reason of a `MediaProcessingError`, else `PROCESSING_ERROR`. */
export function failReasonOf(error: unknown): MediaFailReason {
  const reason = error instanceof MediaProcessingError ? error.reason : null;
  return toMediaFailReason(reason) ?? 'PROCESSING_ERROR';
}

/** Messages of sharp (libvips) for an input that is larger than the pixel limit. */
const PIXEL_LIMIT = /pixel limit/i;
/** Messages of sharp for a time-out of the operation. */
const SHARP_TIMEOUT = /timeout/i;

/**
 * Maps an error of sharp to a permanent failure. The pixel limit gives `TOO_LARGE`, a time-out gives
 * `PROCESSING_ERROR`, and a decode error gives `CORRUPT_FILE`.
 */
export function sharpFailure(error: unknown, step: string): MediaProcessingError {
  if (error instanceof MediaProcessingError) return error;
  const message = error instanceof Error ? error.message : '';
  if (PIXEL_LIMIT.test(message))
    return new MediaProcessingError('TOO_LARGE', step, { cause: error });
  if (SHARP_TIMEOUT.test(message))
    return new MediaProcessingError('PROCESSING_ERROR', step, { cause: error });
  return new MediaProcessingError('CORRUPT_FILE', step, { cause: error });
}
