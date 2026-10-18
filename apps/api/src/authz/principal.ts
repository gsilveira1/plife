import type { LinkScope, LinkType } from '@personallife/contracts';
import type { Request } from 'express';
import { ForbiddenError } from '../common/errors/domain-error';

/** Authenticated admin or trainer (JWT). */
export interface UserPrincipal {
  kind: 'user';
  userId: string;
  /** Active tenant. Null for platform users outside an impersonation. */
  tenantId: string | null;
  roleIds: string[];
  roleKeys: string[];
  permissions: ReadonlySet<string>;
  /** True when at least one role has the PLATFORM scope. */
  isPlatform: boolean;
  impersonation?: { auditId: string; reason: string; expiresAt: string };
  /** Set when the request carries a short-lived MFA token instead of an access token. */
  mfaPurpose?: 'setup' | 'login';
}

/** Client session through a magic link (RN13 to RN20). */
export interface LinkPrincipal {
  kind: 'link';
  linkId: string;
  linkVersion: number;
  tenantId: string;
  clientId: string;
  linkType: LinkType;
  anamnesisId: string | null;
  scopes: readonly LinkScope[];
  consentGiven: boolean;
}

export type Principal = UserPrincipal | LinkPrincipal;

export interface RequestWithPrincipal extends Request {
  id?: string;
  principal?: Principal;
}

/**
 * The user of a `@RequirePermission` route (finding A10: one copy for all the controllers). The global guard
 * lets only a user principal reach the route, so another principal is a defect of the code (500).
 */
export function userOf(request: RequestWithPrincipal): UserPrincipal {
  if (request.principal?.kind !== 'user') throw new Error('User principal expected');
  return request.principal;
}

/** The link session of a `@RequireLinkScope` route. The guard lets only a link principal reach the route. */
export function linkOf(request: RequestWithPrincipal): LinkPrincipal {
  if (request.principal?.kind !== 'link') throw new Error('Link principal expected');
  return request.principal;
}

/** The active tenant of the user. A platform user outside an impersonation has none (403). */
export function tenantOf(user: UserPrincipal): string {
  if (!user.tenantId) throw new ForbiddenError('No active tenant');
  return user.tenantId;
}

export function actorOf(principal: Principal | undefined): {
  actorType: 'USER' | 'MAGIC_LINK' | 'SYSTEM';
  actorId: string;
} {
  if (!principal) return { actorType: 'SYSTEM', actorId: 'anonymous' };
  if (principal.kind === 'user') return { actorType: 'USER', actorId: principal.userId };
  return { actorType: 'MAGIC_LINK', actorId: principal.linkId };
}
