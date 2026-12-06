import { Injectable } from '@nestjs/common';
import { PrismaService } from '../tenancy/prisma.service';
import { getLogger } from '../telemetry/logger';
import { noticeRetentionCutoff } from './notice-retention';

/**
 * The deletion of notices (notices plan, step 3). `notices` is a strict RLS table, so each method works in
 * the context of one tenant. Each method is idempotent: a second call deletes nothing. The LGPD purge of a
 * client is in `NoticesClientData`.
 */
@Injectable()
export class NoticeRetentionService {
  private readonly logger = getLogger('notices.retention');

  constructor(private readonly prisma: PrismaService) {}

  /**
   * The job `notices.purge` calls this once for each tenant. It deletes the notices of the tenant with no
   * event in `NOTICE_RETENTION_DAYS` days, and returns the count.
   */
  async purgeExpired(tenantId: string, now: Date): Promise<number> {
    const cutoff = noticeRetentionCutoff(now);
    const result = await this.prisma.forTenant(tenantId).notice.deleteMany({
      where: { tenantId, updatedAt: { lt: cutoff } },
    });
    if (result.count > 0)
      this.logger.info({ tenantId, deleted: result.count }, 'expired notices purged');
    return result.count;
  }
}
