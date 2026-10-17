import type { JobTarget, JobType, TenantJobData } from './job-definitions';
import { jobIdOf, queueNames, singletonKeyOf } from './job-definitions';

/** The pg-boss insert port of the fan-out. `insert` returns the ids of the rows that it inserted. */
export interface JobInserter {
  insert(
    name: string,
    jobs: { id: string; singletonKey: string; data: TenantJobData }[],
    options: { returnId: true },
  ): Promise<string[] | null>;
}

export interface FanOutResult {
  targets: number;
  enqueued: number;
  /** Targets that already had a job in this window (the same singleton key). */
  skipped: number;
}

/** The size of one insert. Each insert is one statement. */
export const FAN_OUT_CHUNK = 500;

/**
 * Sends one child job for each target. Each child has the singleton key `<type>:<tenantId>:<window>` and a
 * job id that comes from the key, so a second fan-out in the same window inserts nothing (idempotent).
 */
export async function fanOut(
  inserter: JobInserter,
  type: JobType,
  targets: readonly JobTarget[],
  window: string,
): Promise<FanOutResult> {
  const { tenant } = queueNames(type);
  let enqueued = 0;
  for (let start = 0; start < targets.length; start += FAN_OUT_CHUNK) {
    const jobs = targets.slice(start, start + FAN_OUT_CHUNK).map((target) => {
      const singletonKey = singletonKeyOf(type, target, window);
      return { id: jobIdOf(singletonKey), singletonKey, data: { tenantId: target, window } };
    });
    const inserted = await inserter.insert(tenant, jobs, { returnId: true });
    enqueued += inserted?.length ?? 0;
  }
  return { targets: targets.length, enqueued, skipped: targets.length - enqueued };
}
