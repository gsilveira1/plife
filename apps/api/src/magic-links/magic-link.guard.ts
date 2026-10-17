import { Injectable } from '@nestjs/common';
import { bearerToken } from '../auth/jwt-authenticator';
import { TokenService } from '../auth/token.service';
import type { LinkPrincipal, RequestWithPrincipal } from '../authz/principal';
import { UnauthenticatedError } from '../common/errors/domain-error';
import { TenantContext } from '../tenancy/tenant-context';
import { MagicLinksService } from './magic-links.service';

/**
 * Validates the link session JWT and the link row on every request (section 7.3 step 2).
 * Sets the tenant context. The `PermissionsGuard` applies the scope and the consent rule (RN20).
 */
@Injectable()
export class MagicLinkGuard {
  constructor(
    private readonly tokens: TokenService,
    private readonly links: MagicLinksService,
    private readonly context: TenantContext,
  ) {}

  async authenticate(request: RequestWithPrincipal): Promise<LinkPrincipal> {
    if (request.principal?.kind === 'link') return request.principal;
    const token = bearerToken(request);
    if (!token) throw new UnauthenticatedError('Missing link session', 'LINK_INVALID');
    let claims;
    try {
      claims = await this.tokens.verifyLinkSession(token);
    } catch {
      throw new UnauthenticatedError('Link session is invalid or expired', 'LINK_INVALID');
    }
    const principal = await this.links.loadSession(claims);
    request.principal = principal;
    if (this.context.get()) this.context.set({ tenantId: principal.tenantId, userId: null });
    return principal;
  }
}
