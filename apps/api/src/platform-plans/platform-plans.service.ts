import { Injectable } from '@nestjs/common';
import { metrics } from '@opentelemetry/api';
import { Plan } from '@personallife/contracts';
import type { PlatformPlanCatalog } from '@personallife/contracts';
import type { UserPrincipal } from '../authz/principal';
import { ForbiddenError } from '../common/errors/domain-error';
import { PlatformConfigService } from '../common/platform-config.service';
import { PrismaService } from '../tenancy/prisma.service';
import { getLogger } from '../telemetry/logger';

export const NO_ACTIVE_TENANT = 'No active tenant';

export const missingTenantCounter = metrics
  .getMeter('personallife-api')
  .createCounter('personallife.platform_plans.tenant_missing', {
    description: 'Reads of the plan catalog with a session tenant that the database does not have',
  });

/**
 * RN43: the read-only catalog of the platform plans for a trainer. The limits and the prices come from
 * `PlatformConfigService` (one cached read of `platform_config`). The only tenant data in the answer is
 * the plan of the tenant of the session.
 */
@Injectable()
export class PlatformPlansService {
  private readonly logger = getLogger('platform-plans');

  constructor(
    private readonly prisma: PrismaService,
    private readonly platformConfig: PlatformConfigService,
  ) {}

  async catalog(user: UserPrincipal): Promise<PlatformPlanCatalog> {
    // A platform user outside an impersonation has no tenant, thus no current plan: 403.
    const tenantId = user.tenantId;
    if (!tenantId) throw new ForbiddenError(NO_ACTIVE_TENANT);
    const [config, tenant] = await Promise.all([
      this.platformConfig.get(),
      this.prisma.forTenant(tenantId).tenant.findUnique({
        where: { id: tenantId },
        select: { plan: true },
      }),
    ]);
    if (!tenant) {
      missingTenantCounter.add(1);
      this.logger.warn({ tenantId, userId: user.userId }, 'session tenant not found');
      throw new ForbiddenError(NO_ACTIVE_TENANT);
    }
    return {
      plans: Plan.options.map((plan) => ({
        plan,
        clientLimit: config.planLimits[plan],
        priceCents: config.planPrices[plan],
      })),
      currentPlan: tenant.plan,
    };
  }
}
