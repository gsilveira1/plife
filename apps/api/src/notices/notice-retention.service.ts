import { Injectable } from '@nestjs/common';
import { PrismaService } from '../tenancy/prisma.service';
import type { TenantTx } from '../tenancy/prisma.service';
import { getLogger } from '../telemetry/logger';
import { noticeMailLogCutoff, noticeRetentionCutoff } from './notice-retention';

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

  /**
   * The job `notices.purge` also calls this once for each tenant. It deletes the `notice_mail_log` rows of
   * the tenant older than `NOTICE_MAIL_LOG_RETENTION_DAYS` days, and returns the count.
   */
  async purgeMailLog(tenantId: string, now: Date): Promise<number> {
    const cutoff = noticeMailLogCutoff(now);
    const result = await this.prisma.forTenant(tenantId).noticeMailLog.deleteMany({
      where: { tenantId, sentAt: { lt: cutoff } },
    });
    if (result.count > 0)
      this.logger.info({ tenantId, deleted: result.count }, 'expired notice mail log rows purged');
    return result.count;
  }

  /**
   * Deletes the notices of one user in one tenant, when the user stops being a member of the tenant. Call it
   * in the transaction that removes the membership, so both changes commit together. `tx` must be a
   * transaction of `PrismaService.forTenant(tenantId)`.
   */
  async deleteForMember(tx: TenantTx, tenantId: string, userId: string): Promise<number> {
    const result = await tx.notice.deleteMany({ where: { tenantId, userId } });
    this.logger.info(
      { tenantId, userId, deleted: result.count },
      'notices of a removed member deleted',
    );
    return result.count;
  }
}
