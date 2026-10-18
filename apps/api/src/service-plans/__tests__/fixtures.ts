/* Test support of the service plans unit tests: fake principals, rows, and a fake tenant Prisma client. */
import { vi } from 'vitest';
import type { UserPrincipal } from '../../authz/principal';
import type { ServicePlan } from '../../generated/prisma/client';
import type { PrismaService, TenantTx } from '../../tenancy/prisma.service';
import type { ClientPlanRow } from '../service-plans.mapper';

export const TENANT = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f61';
export const TRAINER = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f03';
export const OTHER_TRAINER = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f04';
export const CLIENT = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f02';
export const PLAN = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f10';
export const NOW = new Date('2026-10-18T12:00:00.000Z');

export const trainer: UserPrincipal = {
  kind: 'user',
  userId: TRAINER,
  tenantId: TENANT,
  roleIds: [],
  roleKeys: ['TRAINER'],
  permissions: new Set([
    'client:read:own',
    'client:write',
    'service-plan:read',
    'service-plan:write',
  ]),
  isPlatform: false,
};

export function planRow(overrides: Partial<ServicePlan> = {}): ServicePlan {
  return {
    id: PLAN,
    tenantId: TENANT,
    name: 'Consultoria mensal',
    description: null,
    priceCents: 30_000,
    period: 'MONTHLY',
    active: true,
    version: 1,
    createdById: TRAINER,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

export function periodRow(overrides: Partial<ClientPlanRow> = {}): ClientPlanRow {
  return {
    id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f20',
    tenantId: TENANT,
    clientId: CLIENT,
    planId: PLAN,
    priceCents: 30_000,
    period: 'MONTHLY',
    startsOn: new Date('2026-09-01T00:00:00.000Z'),
    endsOn: null,
    assignedById: TRAINER,
    createdAt: NOW,
    plan: { name: 'Consultoria mensal' },
    ...overrides,
  };
}

/** A tenant client whose `$transaction` runs the callback on one fake transaction object. */
export function fakePrisma(): { prisma: PrismaService; tx: TenantTx } {
  const tx = {} as TenantTx;
  const db = { tenantId: TENANT, $transaction: vi.fn((fn: (t: TenantTx) => unknown) => fn(tx)) };
  return { prisma: { forTenant: () => db } as unknown as PrismaService, tx };
}
