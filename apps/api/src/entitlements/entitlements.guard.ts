import { Injectable } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Entitlement } from '@personallife/contracts';
import type { RequestWithPrincipal } from '../authz/principal';
import {
  ForbiddenError,
  NotFoundError,
  UnauthenticatedError,
  ValidationError,
} from '../common/errors/domain-error';
import { PrismaService } from '../tenancy/prisma.service';
import { getLogger } from '../telemetry/logger';
import { REQUIRE_ENTITLEMENT_KEY } from './decorators';
import { EntitlementsService } from './entitlements.service';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Applies `@RequireEntitlement(feature)` (RN29). Runs after the global `PermissionsGuard`, so the principal
 * and the tenant are known. A client of another tenant is invisible (404); a flag off answers 403.
 */
@Injectable()
export class EntitlementsGuard implements CanActivate {
  private readonly logger = getLogger('entitlements');

  constructor(
    private readonly reflector: Reflector,
    private readonly entitlements: EntitlementsService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const feature = this.reflector.getAllAndOverride<Entitlement | undefined>(
      REQUIRE_ENTITLEMENT_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!feature) return true;
    const request = context.switchToHttp().getRequest<RequestWithPrincipal>();
    const principal = request.principal;
    if (!principal) throw new UnauthenticatedError();
    const tenantId = principal.tenantId;
    if (!tenantId) throw new ForbiddenError('No active tenant');
    const clientId = principal.kind === 'link' ? principal.clientId : request.params?.['id'];
    if (typeof clientId !== 'string' || !UUID_PATTERN.test(clientId))
      throw new ValidationError('Client id must be a UUID', [
        { path: 'id', message: 'Must be a UUID' },
      ]);
    const state = await this.entitlements.stateOf(clientId, this.prisma.forTenant(tenantId));
    if (!state) throw new NotFoundError('Client not found');
    if (!state[feature]) {
      this.logger.info({ tenantId, feature }, 'entitlement is off for the client (RN29)');
      throw new ForbiddenError(
        `The feature ${feature} is not enabled for this client`,
        'ENTITLEMENT_DISABLED',
      );
    }
    return true;
  }
}
