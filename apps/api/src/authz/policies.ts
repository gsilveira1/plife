import { Injectable } from '@nestjs/common';
import { hasPermission } from '@personallife/authz';
import type { Permission } from '@personallife/authz';
import { ForbiddenError } from '../common/errors/domain-error';
import type { UserPrincipal } from './principal';

/** Resource owned by a trainer. */
export interface TrainerOwned {
  trainerId: string;
}

/**
 * Ownership policies (section 5.3): the guard opens the route, the policy decides `:own` against `:tenant`.
 * `client:read:tenant` (TENANT_OWNER) sees every client; `client:read:own` (TRAINER) only the own clients.
 * Writes follow the same rule: a trainer writes only the own clients.
 */
export class ClientPolicy {
  static canRead(user: UserPrincipal, client: TrainerOwned): boolean {
    if (hasPermission(user.permissions, 'client:read:tenant')) return true;
    return hasPermission(user.permissions, 'client:read:own') && client.trainerId === user.userId;
  }

  static canWrite(user: UserPrincipal, client: TrainerOwned): boolean {
    if (!hasPermission(user.permissions, 'client:write')) return false;
    if (hasPermission(user.permissions, 'client:read:tenant')) return true;
    return client.trainerId === user.userId;
  }
}

/** Reusable helper for the feature modules: checks a permission and an ownership rule, or throws 403. */
@Injectable()
export class PolicyService {
  has(user: UserPrincipal, permission: Permission): boolean {
    return hasPermission(user.permissions, permission);
  }

  require(user: UserPrincipal, permission: Permission): void {
    if (!this.has(user, permission)) throw new ForbiddenError(`Missing permission ${permission}`);
  }

  /** Throws 404-like 403 when the trainer does not own the client and has no tenant-wide read. */
  requireClientRead(user: UserPrincipal, client: TrainerOwned): void {
    if (!ClientPolicy.canRead(user, client))
      throw new ForbiddenError('Client is not under your responsibility');
  }

  requireClientWrite(user: UserPrincipal, client: TrainerOwned): void {
    if (!ClientPolicy.canWrite(user, client))
      throw new ForbiddenError('Client is not under your responsibility');
  }

  /** Ownership for sheets, assessments, and other trainer-owned resources: same rule as the client. */
  canManageOwned(
    user: UserPrincipal,
    resource: TrainerOwned,
    tenantWidePermission: Permission,
  ): boolean {
    if (hasPermission(user.permissions, tenantWidePermission)) return true;
    return resource.trainerId === user.userId;
  }
}
