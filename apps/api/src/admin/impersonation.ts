import type { AccessTokenInput } from '../auth/token.service';

/** RN05: the access with reason lives 30 minutes. */
export const IMPERSONATION_TTL_SECONDS = 30 * 60;

export interface ImpersonationInput {
  adminUserId: string;
  tenantId: string;
  /** Id of the system role TENANT_OWNER: the admin uses the trainer routes of that tenant. */
  tenantOwnerRoleId: string;
  auditId: string;
  reason: string;
  now: Date;
}

/** Builds the claims of the impersonation token. Pure: the unit test checks the shape. */
export function buildImpersonationClaims(input: ImpersonationInput): AccessTokenInput & {
  expiresAt: Date;
} {
  const expiresAt = new Date(input.now.getTime() + IMPERSONATION_TTL_SECONDS * 1000);
  return {
    sub: input.adminUserId,
    tenantId: input.tenantId,
    roleIds: [input.tenantOwnerRoleId],
    impersonation: {
      auditId: input.auditId,
      reason: input.reason,
      expiresAt: expiresAt.toISOString(),
    },
    expiresAt,
  };
}
