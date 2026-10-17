import { Injectable } from '@nestjs/common';
import type { AssessmentType, ClientEntitlements, Entitlement } from '@personallife/contracts';
import { PrismaService } from '../tenancy/prisma.service';
import type { TenantTx } from '../tenancy/prisma.service';

export const FEATURE_BY_ASSESSMENT_TYPE: Record<AssessmentType, Entitlement> = {
  SKINFOLD: 'SKINFOLD_ASSESSMENT',
  POSTURE: 'POSTURE_ASSESSMENT',
};

/** Rows of `client_entitlements` to the flags map. A missing row means off (RN29). */
export function toEntitlementsMap(
  rows: readonly { feature: Entitlement; enabled: boolean }[],
): ClientEntitlements {
  const map: ClientEntitlements = { POSTURE_ASSESSMENT: false, SKINFOLD_ASSESSMENT: false };
  for (const row of rows) map[row.feature] = row.enabled;
  return map;
}

/** Feature flags of each client (RN29). The flags are read on the tenant-scoped client. */
@Injectable()
export class EntitlementsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Flags of one client. Null when the client does not exist in the tenant or is deleted. */
  async stateOf(
    clientId: string,
    db: TenantTx = this.prisma.current(),
  ): Promise<ClientEntitlements | null> {
    const client = await db.client.findUnique({
      where: { id: clientId },
      select: { deletedAt: true, entitlements: { select: { feature: true, enabled: true } } },
    });
    if (!client || client.deletedAt) return null;
    return toEntitlementsMap(client.entitlements);
  }

  async isEnabled(clientId: string, feature: Entitlement, db?: TenantTx): Promise<boolean> {
    const state = await this.stateOf(clientId, db);
    return state?.[feature] === true;
  }

  /** Assessment types the client may see (RN35). */
  async enabledAssessmentTypes(clientId: string, db?: TenantTx): Promise<AssessmentType[]> {
    const state = await this.stateOf(clientId, db);
    if (!state) return [];
    return (Object.keys(FEATURE_BY_ASSESSMENT_TYPE) as AssessmentType[]).filter(
      (type) => state[FEATURE_BY_ASSESSMENT_TYPE[type]],
    );
  }
}
