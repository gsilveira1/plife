import type { LinkScope, LinkType } from '@personallife/contracts';
import type { Request } from 'express';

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

export function actorOf(principal: Principal | undefined): {
  actorType: 'USER' | 'MAGIC_LINK' | 'SYSTEM';
  actorId: string;
} {
  if (!principal) return { actorType: 'SYSTEM', actorId: 'anonymous' };
  if (principal.kind === 'user') return { actorType: 'USER', actorId: principal.userId };
  return { actorType: 'MAGIC_LINK', actorId: principal.linkId };
}
