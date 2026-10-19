import { Injectable } from '@nestjs/common';
import { hasPermission } from '@personallife/authz';
import { ClientPolicy } from '../authz/policies';
import type { TrainerOwned } from '../authz/policies';
import type { UserPrincipal } from '../authz/principal';
import { ForbiddenError } from '../common/errors/domain-error';

/**
 * Ownership policy of the client plans (section 16.1). The guard checks `service-plan:read` or
 * `service-plan:write`. The policy then applies the client rule of section 5.3: `client:read:tenant`
 * (TENANT_OWNER) reaches every client, `client:read:own` (TRAINER) only the clients where `trainerId` is
 * the user. A write of the plan of a client also needs `client:write` (`ClientPolicy.canWrite`, P2-S7).
 * The plans themselves belong to the tenant, so the plan routes have no ownership rule.
 */
@Injectable()
export class ServicePlanPolicy {
  static canReadClientPlan(user: UserPrincipal, client: TrainerOwned): boolean {
    return (
      hasPermission(user.permissions, 'service-plan:read') && ClientPolicy.canRead(user, client)
    );
  }

  static canWriteClientPlan(user: UserPrincipal, client: TrainerOwned): boolean {
    return (
      hasPermission(user.permissions, 'service-plan:write') && ClientPolicy.canWrite(user, client)
    );
  }

  requireClientPlanRead(user: UserPrincipal, client: TrainerOwned): void {
    if (!ServicePlanPolicy.canReadClientPlan(user, client))
      throw new ForbiddenError('Client is not under your responsibility');
  }

  requireClientPlanWrite(user: UserPrincipal, client: TrainerOwned): void {
    if (!ServicePlanPolicy.canWriteClientPlan(user, client))
      throw new ForbiddenError('Client is not under your responsibility');
  }
}
