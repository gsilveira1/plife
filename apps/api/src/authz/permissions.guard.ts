import { Injectable } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { hasPermission } from '@personallife/authz';
import type { Permission } from '@personallife/authz';
import type { LinkScope } from '@personallife/contracts';
import { JwtAuthenticator } from '../auth/jwt-authenticator';
import { AUTHENTICATED_KEY } from '../common/decorators/authenticated.decorator';
import type { AuthenticatedOptions } from '../common/decorators/authenticated.decorator';
import { PUBLIC_KEY } from '../common/decorators/public.decorator';
import { ForbiddenError, UnauthenticatedError } from '../common/errors/domain-error';
import { MagicLinkGuard } from '../magic-links/magic-link.guard';
import { getLogger } from '../telemetry/logger';
import { LINK_SCOPE_KEY, PERMISSION_KEY } from './decorators';
import type { RequestWithPrincipal } from './principal';

/**
 * Global guard (section 5.3 and 7.3). A route is allowed only when it carries one of:
 * `@Public()`, `@Authenticated()`, `@RequirePermission(p)`, or `@RequireLinkScope(s)`.
 * A route without a decorator is denied and logged as an error.
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  private readonly logger = getLogger('authz');

  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtAuthenticator,
    private readonly magicLink: MagicLinkGuard,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    const request = context.switchToHttp().getRequest<RequestWithPrincipal>();

    if (this.reflector.getAllAndOverride<boolean | undefined>(PUBLIC_KEY, targets)) return true;

    const linkScope = this.reflector.getAllAndOverride<LinkScope | undefined>(
      LINK_SCOPE_KEY,
      targets,
    );
    if (linkScope !== undefined) {
      const principal = await this.magicLink.authenticate(request);
      if (!principal.scopes.includes(linkScope))
        throw new ForbiddenError(`Link has no scope ${linkScope}`);
      if (!principal.consentGiven && linkScope !== 'consent:accept') {
        throw new ForbiddenError('Consent is required before this action', 'CONSENT_REQUIRED');
      }
      return true;
    }

    const permission = this.reflector.getAllAndOverride<Permission | undefined>(
      PERMISSION_KEY,
      targets,
    );
    const authenticated = this.reflector.getAllAndOverride<AuthenticatedOptions | undefined>(
      AUTHENTICATED_KEY,
      targets,
    );
    if (permission === undefined && authenticated === undefined) {
      this.logger.error(
        { method: request.method, path: request.path },
        'route without an access decorator: denied by default',
      );
      throw new ForbiddenError('Route has no access policy');
    }

    const principal = await this.jwt.authenticate(request, {
      allowMfaSetupToken: authenticated?.allowMfaSetupToken === true,
    });
    if (permission !== undefined) {
      if (principal.mfaPurpose)
        throw new UnauthenticatedError('Complete the MFA setup first', 'MFA_REQUIRED');
      if (!hasPermission(principal.permissions, permission))
        throw new ForbiddenError(`Missing permission ${permission}`);
    }
    return true;
  }
}
