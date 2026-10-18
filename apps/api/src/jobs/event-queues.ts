import type { Queue } from 'pg-boss';
import type { PgBoss, RetryPolicy } from './boss';
import type { EventJobQueues } from './job-definitions';

type QueueOptions = Omit<Queue, 'name' | 'policy'>;

function optionsOf(
  queues: EventJobQueues,
  retry: RetryPolicy,
  expireInSeconds: number,
): QueueOptions {
  return {
    retryLimit: retry.retryLimit,
    retryDelay: retry.retryDelaySeconds,
    retryBackoff: true,
    expireInSeconds,
    deadLetter: queues.deadLetter,
  };
}

/**
 * Creates the queues of an event job (no cron, no fan-out) when they do not exist:
 * - the queue, with the policy `exclusive`: one live job for each singleton key;
 * - its dead-letter queue.
 * The function never changes an existing queue. Patch 1 (`media.process`) and patch 2 (`auth.mail`) use it.
 */
export async function ensureEventQueues(
  boss: Pick<PgBoss, 'getQueue' | 'createQueue'>,
  queues: EventJobQueues,
  retry: RetryPolicy,
  expireInSeconds: number,
): Promise<void> {
  if (!(await boss.getQueue(queues.deadLetter))) await boss.createQueue(queues.deadLetter);
  if (await boss.getQueue(queues.queue)) return;
  await boss.createQueue(queues.queue, {
    ...optionsOf(queues, retry, expireInSeconds),
    policy: 'exclusive',
  });
}

/**
 * The owner of an event job (the process that runs its handler) creates the queues, and then applies its
 * current retry options. A queue that another process created keeps the options of that moment.
 * pg-boss cannot change the policy of an existing queue; `updateQueue` changes only these options.
 */
export async function configureEventQueues(
  boss: Pick<PgBoss, 'getQueue' | 'createQueue' | 'updateQueue'>,
  queues: EventJobQueues,
  retry: RetryPolicy,
  expireInSeconds: number,
): Promise<void> {
  await ensureEventQueues(boss, queues, retry, expireInSeconds);
  await boss.updateQueue(queues.queue, optionsOf(queues, retry, expireInSeconds));
}
