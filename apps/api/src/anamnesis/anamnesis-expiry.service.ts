import { Injectable } from '@nestjs/common';
import { metrics } from '@opentelemetry/api';
import { NoticesService } from '../notices/notices.service';
import { PrismaService } from '../tenancy/prisma.service';
import { getLogger } from '../telemetry/logger';
import { anamnesisNoticeSubject } from './anamnesis-notices';

const expiredCounter = metrics
  .getMeter('personallife-api')
  .createCounter('personallife.anamnesis.expired', {
    description: 'Pending anamneses marked EXPIRED (RN19)',
  });

/**
 * Expiry of pending anamneses (RN19). `expirePending` runs lazily before the trainer reads a list.
 * A future scheduler calls it for each tenant (it needs a tenant id because of the RLS). There is no
 * cron framework in the MVP.
 */
@Injectable()
export class AnamnesisExpiryService {
  private readonly logger = getLogger('anamnesis-expiry');

  constructor(
    private readonly prisma: PrismaService,
    private readonly notices: NoticesService,
  ) {}

  /**
   * Marks the PENDING rows past `expiresAt` as EXPIRED, revokes their links, and raises one
   * `ANAMNESIS_EXPIRED` notice for each expired row, in one transaction. Returns the count.
   * The UPDATE returns only the rows that it changed, so a parallel run does not raise a notice two times.
   */
  async expirePending(tenantId: string, now: Date): Promise<number> {
    const db = this.prisma.forTenant(tenantId);
    return db.$transaction(async (tx) => {
      const expired = await tx.anamnesis.updateManyAndReturn({
        where: { status: 'PENDING', expiresAt: { lte: now } },
        data: { status: 'EXPIRED' },
        select: { id: true, clientId: true },
      });
      if (expired.length === 0) return 0;
      await tx.magicLink.updateMany({
        where: {
          type: 'ANAMNESIS',
          anamnesisId: { in: expired.map((row) => row.id) },
          revokedAt: null,
        },
        data: { revokedAt: now, version: { increment: 1 } },
      });
      for (const row of expired) {
        await this.notices.raise(tx, tenantId, 'ANAMNESIS_EXPIRED', anamnesisNoticeSubject(row));
      }
      expiredCounter.add(expired.length);
      this.logger.info({ tenantId, count: expired.length }, 'pending anamneses expired');
      return expired.length;
    });
  }
}
