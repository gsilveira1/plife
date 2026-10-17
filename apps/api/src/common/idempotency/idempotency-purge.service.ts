import { Injectable } from '@nestjs/common';

/**
 * PLACEHOLDER for the job runner (branch `feature/jobs-runner`). A different wave 3 agent writes the real
 * service at this path. The orchestrator keeps the real service at the merge and drops this file.
 */
@Injectable()
export class IdempotencyPurgeService {
  /** Deletes the expired `idempotency_keys` rows of one tenant, or the platform rows when `tenantId` is `null`. */
  async purgeExpired(tenantId: string | null, now: Date): Promise<number> {
    void tenantId;
    void now;
    throw new Error('not implemented');
  }
}
