import type { PgBoss } from './boss';
import type { RetryPolicy } from './boss';
import { MEDIA_PROCESS_QUEUES } from './job-definitions';

/** The time that a `media.process` job can stay active before pg-boss expires it (and retries it). */
export const MEDIA_PROCESS_EXPIRE_SECONDS = 15 * 60;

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
): Promise<void> {
  const { queue, deadLetter } = MEDIA_PROCESS_QUEUES;
  if (!(await boss.getQueue(deadLetter))) await boss.createQueue(deadLetter);
  if (await boss.getQueue(queue)) return;
  await boss.createQueue(queue, {
    policy: 'exclusive',
    retryLimit: retry.retryLimit,
    retryDelay: retry.retryDelaySeconds,
    retryBackoff: true,
    expireInSeconds: MEDIA_PROCESS_EXPIRE_SECONDS,
    deadLetter,
  });
}
