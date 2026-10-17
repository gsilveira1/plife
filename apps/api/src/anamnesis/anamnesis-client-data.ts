import { Injectable } from '@nestjs/common';
import type { ClientExportContext, ClientExportContributor } from '../clients/client-export';
import type { ClientDataPurger, ClientPurgeResult } from '../clients/client-purge';
import type { TenantTx } from '../tenancy/prisma.service';
import { AnamnesisExportService } from './anamnesis-export.service';

/**
 * LGPD data of the anamnesis module (section 9, A1/S1). The export gives the decrypted answers of every
 * anamnesis of the client. The purge removes the ciphertext, the key version, and the RN38 alert; the row
 * stays without health data (status and dates only).
 */
@Injectable()
export class AnamnesisClientData implements ClientExportContributor, ClientDataPurger {
  readonly section = 'anamneses' as const;

  constructor(private readonly exports: AnamnesisExportService) {}

  collect(context: ClientExportContext): Promise<unknown[]> {
    return this.exports.forClient(context.tenantId, context.clientId);
  }

  async purge(tx: TenantTx, _tenantId: string, clientId: string): Promise<ClientPurgeResult> {
    await tx.anamnesis.updateMany({
      where: { clientId },
      data: { answersCiphertext: null, keyVersion: null, medicalClearanceAlert: false },
    });
    return {};
  }
}
