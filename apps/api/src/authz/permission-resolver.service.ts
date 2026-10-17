import { Injectable } from '@nestjs/common';
import type { RoleScope } from '../generated/prisma/client';
import { PrismaService } from '../tenancy/prisma.service';

export interface ResolvedRole {
  id: string;
  key: string;
  scope: RoleScope;
  permissions: readonly string[];
}

export interface ResolvedRoles {
  roles: ResolvedRole[];
  roleKeys: string[];
  permissions: Set<string>;
  isPlatform: boolean;
}

const TTL_MS = 60_000;

/**
 * Resolves the permissions of roles from `RolePermission`, with an in-memory cache of 60 seconds.
 * `invalidate()` clears the cache when roles change.
 */
@Injectable()
export class PermissionResolver {
  private readonly cache = new Map<string, { role: ResolvedRole; expiresAt: number }>();

  constructor(private readonly prisma: PrismaService) {}

  async resolve(
    roleIds: readonly string[],
    tenantId: string | null,
    now = Date.now(),
  ): Promise<ResolvedRoles> {
    const roles: ResolvedRole[] = [];
    const missing: string[] = [];
    for (const id of roleIds) {
      const cached = this.cache.get(id);
      if (cached && cached.expiresAt > now) roles.push(cached.role);
      else missing.push(id);
    }
    if (missing.length > 0) {
      const client = tenantId ? this.prisma.forTenant(tenantId) : this.prisma.base;
      const rows = await client.role.findMany({
        where: { id: { in: missing } },
        include: { permissions: true },
      });
      for (const row of rows) {
        const role: ResolvedRole = {
          id: row.id,
          key: row.key,
          scope: row.scope,
          permissions: row.permissions.map((p) => p.permission),
        };
        this.cache.set(row.id, { role, expiresAt: now + TTL_MS });
        roles.push(role);
      }
    }
    const permissions = new Set<string>();
    for (const role of roles)
      for (const permission of role.permissions) permissions.add(permission);
    return {
      roles,
      roleKeys: roles.map((role) => role.key),
      permissions,
      isPlatform: roles.some((role) => role.scope === 'PLATFORM'),
    };
  }

  invalidate(roleId?: string): void {
    if (roleId) this.cache.delete(roleId);
    else this.cache.clear();
  }
}
