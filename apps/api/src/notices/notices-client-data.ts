import { Injectable } from '@nestjs/common';
import type { ClientDataPurger, ClientPurgeResult } from '../clients/client-purge';
import type { TenantTx } from '../tenancy/prisma.service';

/**
 * LGPD purge of the notices (notices plan, step 3). A notice has no personal data, but it links a user of
 * the tenant to the client. The anonymization deletes the notices of the client. The notices have no export
 * contributor: the export has no `notices` section (section 6 of `docs/implementation-plan.md`).
 */
@Injectable()
export class NoticesClientData implements ClientDataPurger {
  readonly section = 'notices' as const;

  async purge(tx: TenantTx, tenantId: string, clientId: string): Promise<ClientPurgeResult> {
    await tx.notice.deleteMany({ where: { tenantId, clientId } });
    return {};
  }
}
