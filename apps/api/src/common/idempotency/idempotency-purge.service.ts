import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../tenancy/prisma.service';
import { getLogger } from '../../telemetry/logger';

/**
 * Deletes the expired rows of the idempotency store (S3/A7, A6). The job runner calls it once for each
 * tenant and once with `tenantId = null` for the platform rows. RLS on `idempotency_keys` matches the
 * context with `IS NOT DISTINCT FROM`, so a call without a tenant context reaches only the platform rows.
 */
@Injectable()
export class IdempotencyPurgeService {
  private readonly logger = getLogger('idempotency.purge');

  constructor(private readonly prisma: PrismaService) {}

  /** Deletes the rows with `expiresAt <= now` of one tenant (or of the platform) and returns the count. */
  async purgeExpired(tenantId: string | null, now: Date): Promise<number> {
    const where = { tenantId, expiresAt: { lte: now } };
    try {
      const result = tenantId
        ? await this.prisma.forTenant(tenantId).idempotencyKey.deleteMany({ where })
        : await this.prisma.base.idempotencyKey.deleteMany({ where });
      if (result.count > 0)
        this.logger.info({ tenantId, deleted: result.count }, 'expired idempotency keys purged');
      return result.count;
    } catch (error) {
      this.logger.error({ err: error, tenantId }, 'idempotency purge failed');
      throw error;
    }
  }
}
