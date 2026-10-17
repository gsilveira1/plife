import { Injectable } from '@nestjs/common';
import { PermissionResolver } from '../authz/permission-resolver.service';
import type { RequestWithPrincipal, UserPrincipal } from '../authz/principal';
import { Clock } from '../common/clock';
import { ForbiddenError, UnauthenticatedError } from '../common/errors/domain-error';
import { PrismaService } from '../tenancy/prisma.service';
import { TenantContext } from '../tenancy/tenant-context';
import { TokenService } from './token.service';

export function bearerToken(request: {
  header(name: string): string | undefined;
}): string | undefined {
  const header = request.header('authorization');
  if (!header) return undefined;
  const [scheme, token] = header.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token) return undefined;
  return token;
}

/**
 * Validates the access JWT of an admin or trainer and builds the `UserPrincipal` (section 7.3, step 2 and 3).
 * A platform user reaches a tenant only with an `impersonation` claim backed by an audit row (RN05).
 */
@Injectable()
export class JwtAuthenticator {
  constructor(
    private readonly tokens: TokenService,
    private readonly resolver: PermissionResolver,
    private readonly prisma: PrismaService,
    private readonly context: TenantContext,
    private readonly clock: Clock,
  ) {}

  async authenticate(
    request: RequestWithPrincipal,
    options: { allowMfaSetupToken: boolean },
  ): Promise<UserPrincipal> {
    if (request.principal?.kind === 'user') return request.principal;
    const token = bearerToken(request);
    if (!token) throw new UnauthenticatedError('Missing bearer token');

    let principal: UserPrincipal;
    try {
      const claims = await this.tokens.verifyAccessToken(token);
      const resolved = await this.resolver.resolve(claims.roleIds, claims.tenantId);
      if (resolved.isPlatform && claims.tenantId && !claims.impersonation) {
        throw new ForbiddenError(
          'A platform user reaches a tenant only through an impersonation token',
        );
      }
      if (claims.impersonation) {
        if (!claims.tenantId) throw new ForbiddenError('Impersonation token without a tenant');
        if (new Date(claims.impersonation.expiresAt).getTime() <= this.clock.now().getTime()) {
          throw new UnauthenticatedError('Impersonation expired');
        }
        const audit = await this.prisma.forTenant(claims.tenantId).auditLog.findFirst({
          where: {
            id: claims.impersonation.auditId,
            action: 'admin.tenant.access',
            targetId: claims.tenantId,
            actorId: claims.sub,
          },
          select: { id: true },
        });
        if (!audit) throw new ForbiddenError('Impersonation has no audit record');
      }
      principal = {
        kind: 'user',
        userId: claims.sub,
        tenantId: claims.tenantId,
        roleIds: claims.roleIds,
        roleKeys: resolved.roleKeys,
        permissions: resolved.permissions,
        isPlatform: resolved.isPlatform,
        ...(claims.impersonation ? { impersonation: claims.impersonation } : {}),
      };
    } catch (error) {
      if (error instanceof ForbiddenError || error instanceof UnauthenticatedError) throw error;
      if (options.allowMfaSetupToken) {
        principal = await this.fromMfaSetupToken(token);
      } else {
        throw new UnauthenticatedError('Invalid or expired token');
      }
    }

    request.principal = principal;
    if (this.context.get())
      this.context.set({ tenantId: principal.tenantId, userId: principal.userId });
    return principal;
  }

  private async fromMfaSetupToken(token: string): Promise<UserPrincipal> {
    let claims: { sub: string; purpose: string };
    try {
      claims = await this.tokens.verifyMfaToken(token);
    } catch {
      throw new UnauthenticatedError('Invalid or expired token');
    }
    if (claims.purpose !== 'setup') throw new UnauthenticatedError('Invalid or expired token');
    return {
      kind: 'user',
      userId: claims.sub,
      tenantId: null,
      roleIds: [],
      roleKeys: [],
      permissions: new Set(),
      isPlatform: false,
      mfaPurpose: 'setup',
    };
  }
}
