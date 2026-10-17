import { Injectable } from '@nestjs/common';
import { metrics } from '@opentelemetry/api';
import { PrismaService } from '../tenancy/prisma.service';
import { getLogger } from '../telemetry/logger';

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

  constructor(private readonly prisma: PrismaService) {}

  /** Marks the PENDING rows past `expiresAt` as EXPIRED and revokes their links. Returns the count. */
  async expirePending(tenantId: string, now: Date): Promise<number> {
    const db = this.prisma.forTenant(tenantId);
    return db.$transaction(async (tx) => {
      const due = await tx.anamnesis.findMany({
        where: { status: 'PENDING', expiresAt: { lte: now } },
        select: { id: true },
      });
      if (due.length === 0) return 0;
      const ids = due.map((row) => row.id);
      const updated = await tx.anamnesis.updateMany({
        where: { id: { in: ids }, status: 'PENDING' },
        data: { status: 'EXPIRED' },
      });
      await tx.magicLink.updateMany({
        where: { type: 'ANAMNESIS', anamnesisId: { in: ids }, revokedAt: null },
        data: { revokedAt: now, version: { increment: 1 } },
      });
      expiredCounter.add(updated.count);
      this.logger.info({ tenantId, count: updated.count }, 'pending anamneses expired');
      return updated.count;
    });
  }
}
