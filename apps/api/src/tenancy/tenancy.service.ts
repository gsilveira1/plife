import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { SYSTEM_ROLES } from '@personallife/authz';
import type { SystemRoleKey } from '@personallife/authz';
import { TenantKeyService } from '../crypto/tenant-key.service';
import { PrismaService } from './prisma.service';
import type { TenantTx } from './prisma.service';

export interface CreateTenantInput {
  name: string;
  ownerUserId: string;
  roleKeys?: SystemRoleKey[];
}

export interface CreatedTenant {
  tenantId: string;
  roleIds: string[];
}

/**
 * Tenant creation (RN04): a tenant, the memberships of the owner (TENANT_OWNER + TRAINER by default),
 * and the data key for envelope encryption, in one transaction.
 */
@Injectable()
export class TenancyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantKeys: TenantKeyService,
  ) {}

  async createTenant(input: CreateTenantInput): Promise<CreatedTenant> {
    const tenantId = randomUUID();
    return this.prisma
      .forTenant(tenantId)
      .$transaction((tx) => this.createTenantIn(tx, tenantId, input));
  }

  /**
   * Writes the tenant, the memberships, and the data key in a transaction of the caller. `tx` must be a
   * transaction of `prisma.forTenant(tenantId)`, so that RLS accepts the tenant rows. Patch 2, wave C: the
   * sign-up confirmation creates the user and the tenant in one transaction.
   */
  async createTenantIn(
    tx: TenantTx,
    tenantId: string,
    input: CreateTenantInput,
  ): Promise<CreatedTenant> {
    const roleKeys = input.roleKeys ?? ['TENANT_OWNER', 'TRAINER'];
    for (const key of roleKeys) {
      if (SYSTEM_ROLES[key].scope !== 'TENANT') throw new Error(`Role ${key} is not a tenant role`);
    }
    await tx.tenant.create({ data: { id: tenantId, name: input.name } });
    const roles = await tx.role.findMany({
      where: { tenantId: null, system: true, key: { in: roleKeys } },
      select: { id: true, key: true },
    });
    if (roles.length !== roleKeys.length) {
      throw new Error('System roles are missing. Run the platform seed.');
    }
    await tx.membership.createMany({
      data: roles.map((role) => ({ userId: input.ownerUserId, tenantId, roleId: role.id })),
    });
    await this.tenantKeys.createForTenant(tx, tenantId);
    return { tenantId, roleIds: roles.map((role) => role.id) };
  }

  /** Adds the memberships of a user in an existing tenant (studio scenario). */
  async addMember(
    tx: TenantTx,
    tenantId: string,
    userId: string,
    roleKeys: SystemRoleKey[],
  ): Promise<void> {
    const roles = await tx.role.findMany({
      where: { tenantId: null, system: true, key: { in: roleKeys } },
      select: { id: true },
    });
    await tx.membership.createMany({
      data: roles.map((role) => ({ userId, tenantId, roleId: role.id })),
      skipDuplicates: true,
    });
  }
}
