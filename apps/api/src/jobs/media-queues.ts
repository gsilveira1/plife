import type { PgBoss } from './boss';
import type { RetryPolicy } from './boss';
import { MEDIA_PROCESS_QUEUES } from './job-definitions';

/**
 * The steps of one `media.process` run that each have the time-out `MEDIA_PROCESS_TIMEOUT_SECONDS`.
 * A video has the most: the ffmpeg probe, the conversion, the poster, the probe of the output, and the
 * sharp encode of the poster. An image has two sharp encodes.
 */
export const MEDIA_PROCESS_TIMED_STEPS = 5;

/** The time for the download of the original, the uploads of the variants, and the database writes. */
export const MEDIA_PROCESS_TRANSFER_SECONDS = 300;

/** The default `MEDIA_PROCESS_TIMEOUT_SECONDS` of the configuration. */
const DEFAULT_MEDIA_PROCESS_TIMEOUT_SECONDS = 120;

/**
 * The time that a `media.process` job can stay active before pg-boss expires it and retries it (R-A9).
 * It follows the processing time-out, so pg-boss never expires a run that still works within its limits.
 */
export function mediaProcessExpireSeconds(processTimeoutSeconds: number): number {
  return MEDIA_PROCESS_TIMED_STEPS * processTimeoutSeconds + MEDIA_PROCESS_TRANSFER_SECONDS;
}

/** The expiry for the default time-out (15 minutes). The worker applies the expiry of its configuration. */
export const DEFAULT_MEDIA_PROCESS_EXPIRE_SECONDS = mediaProcessExpireSeconds(
  DEFAULT_MEDIA_PROCESS_TIMEOUT_SECONDS,
);

/**
 * Creates the queues of `media.process` when they do not exist (patch 1, section 15.3):
 * - `media.process`: one job for each item. Policy `exclusive` with the singleton key of the item.
 * - `media.process.dlq`: the dead-letter queue.
 *
 * The API calls it before its first send, so the send does not depend on the start order of the API and
 * the worker. The function never changes an existing queue: the media worker owns the queue options and
 * can update them.
 */
export async function ensureMediaProcessQueues(
  boss: Pick<PgBoss, 'getQueue' | 'createQueue'>,
  retry: RetryPolicy,
  expireInSeconds: number = DEFAULT_MEDIA_PROCESS_EXPIRE_SECONDS,
): Promise<void> {
  const { queue, deadLetter } = MEDIA_PROCESS_QUEUES;
  if (!(await boss.getQueue(deadLetter))) await boss.createQueue(deadLetter);
  if (await boss.getQueue(queue)) return;
  await boss.createQueue(queue, {
    policy: 'exclusive',
    retryLimit: retry.retryLimit,
    retryDelay: retry.retryDelaySeconds,
    retryBackoff: true,
    expireInSeconds,
    deadLetter,
  });
}
