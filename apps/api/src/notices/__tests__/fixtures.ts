/* Test support of the notices unit tests: a fake principal, notice rows, a fixed clock, and a fake Prisma. */
import { vi } from 'vitest';
import type { UserPrincipal } from '../../authz/principal';
import type { Clock } from '../../common/clock';
import type { Notice } from '../../generated/prisma/client';
import type { PrismaService, TenantPrisma, TenantTx } from '../../tenancy/prisma.service';

export const TENANT = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f61';
export const OWNER = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f03';
export const CLIENT = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f02';
export const ANAMNESIS = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f05';
export const NOTICE = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f30';
export const NOW = new Date('2026-12-06T12:00:00.000Z');

export const owner: UserPrincipal = {
  kind: 'user',
  userId: OWNER,
  tenantId: TENANT,
  roleIds: [],
  roleKeys: ['TENANT_OWNER'],
  permissions: new Set(),
  isPlatform: false,
};

export const fixedClock = { now: () => NOW } as Clock;

export function noticeRow(overrides: Partial<Notice> = {}): Notice {
  return {
    id: NOTICE,
    tenantId: TENANT,
    userId: OWNER,
    type: 'ANAMNESIS_SUBMITTED',
    subjectKey: `anamnesis:${ANAMNESIS}`,
    clientId: CLIENT,
    anamnesisId: ANAMNESIS,
    senderId: null,
    occurrences: 1,
    readAt: null,
    resolvedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

/** A tenant client whose `$transaction` runs the callback on `tx`. */
export function fakePrisma(): { prisma: PrismaService; db: TenantPrisma; tx: TenantTx } {
  const tx = {} as TenantTx;
  const db = {
    tenantId: TENANT,
    $transaction: vi.fn((fn: (t: TenantTx) => unknown) => fn(tx)),
  } as unknown as TenantPrisma;
  return { prisma: { forTenant: () => db } as unknown as PrismaService, db, tx };
}
