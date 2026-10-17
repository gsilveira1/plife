import { createBoss } from './boss';
import type { PgBoss } from './boss';
import type { JobType } from './job-definitions';
import { WINDOW_PATTERN, queueNames } from './job-definitions';

/**
 * Sends the primary job of `type`. Without `window`, the primary job uses the current window. Returns the
 * job id, or `null` when a primary job of this type is already queued or active (policy `exclusive`).
 */
export async function sendPrimary(
  boss: Pick<PgBoss, 'send'>,
  type: JobType,
  window?: string,
): Promise<string | null> {
  if (window !== undefined && !WINDOW_PATTERN.test(window)) {
    throw new Error('The window must match [A-Za-z0-9._-]{1,64}');
  }
  return boss.send(queueNames(type).primary, window ? { window } : {});
}

/**
 * Sends the primary job of `type` from a short-lived process (a script). A running API worker does the
 * work. The queues must exist: the API creates them when it starts with `JOBS_ENABLED=true`.
 * Returns the job id, or `null` when a primary job of this type is already queued or active.
 */
export async function enqueuePrimaryJob(
  connectionString: string,
  type: JobType,
  window?: string,
): Promise<string | null> {
  const boss = createBoss({
    connectionString,
    applicationName: 'personallife-jobs-enqueue',
    migrate: false,
    worker: false,
    max: 1,
  });
  await boss.start();
  try {
    return await sendPrimary(boss, type, window);
  } finally {
    await boss.stop({ graceful: false });
  }
}
