import { Injectable } from '@nestjs/common';
import type { AnamnesisDetail } from '@personallife/contracts';
import { PrismaService } from '../tenancy/prisma.service';
import { AnamnesisService } from './anamnesis.service';

/**
 * LGPD export of the anamneses of one client (section 9). The clients slice calls `forClient` from its
 * export use case; the orchestrator wires the `ClientExportContributor` token when it exists.
 * The caller is responsible for the policy check and for the audit row of the export.
 */
@Injectable()
export class AnamnesisExportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly anamneses: AnamnesisService,
  ) {}

  async forClient(tenantId: string, clientId: string): Promise<AnamnesisDetail[]> {
    const db = this.prisma.forTenant(tenantId);
    const rows = await db.anamnesis.findMany({
      where: { clientId },
      include: { template: { select: { id: true, schema: true } } },
      orderBy: { requestedAt: 'asc' },
    });
    return db.$transaction(async (tx) => {
      const out: AnamnesisDetail[] = [];
      for (const row of rows) {
        const answers = await this.anamneses.decryptAnswers(tx, tenantId, row);
        out.push(this.anamneses.toDetail(row, answers));
      }
      return out;
    });
  }
}
