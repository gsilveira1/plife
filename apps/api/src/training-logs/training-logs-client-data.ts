import { Injectable } from '@nestjs/common';
import type { ClientExportContext, ClientExportContributor } from '../clients/client-export';
import type { ClientDataPurger, ClientPurgeResult } from '../clients/client-purge';
import type { TenantTx } from '../tenancy/prisma.service';
import { SESSION_INCLUDE, toSessionDto } from './training-logs.mapper';

/**
 * LGPD data of the training logs module (section 9, A1/S1). The export gives every session with its sets.
 * A session has no free-text notes. The purge removes the perceived effort, the only subjective health
 * value. The sets (reps and loads) stay as anonymous training volume of the tenant.
 */
@Injectable()
export class TrainingLogsClientData implements ClientExportContributor, ClientDataPurger {
  readonly section = 'sessions' as const;

  async collect(context: ClientExportContext): Promise<unknown[]> {
    const rows = await context.db.trainingSession.findMany({
      where: { clientId: context.clientId },
      include: SESSION_INCLUDE,
      orderBy: [{ startedAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map(toSessionDto);
  }

  async purge(tx: TenantTx, _tenantId: string, clientId: string): Promise<ClientPurgeResult> {
    await tx.trainingSession.updateMany({
      where: { clientId },
      data: { perceivedEffort: null },
    });
    return {};
  }
}
