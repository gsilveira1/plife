import type { ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import type { LinkPrincipal, Principal, UserPrincipal } from '../authz/principal';
import { DomainError } from '../common/errors/domain-error';
import type { PrismaService, TenantTx } from '../tenancy/prisma.service';
import { REQUIRE_ENTITLEMENT_KEY } from './decorators';
import { EntitlementsGuard } from './entitlements.guard';
import { EntitlementsService, toEntitlementsMap } from './entitlements.service';

const TENANT = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f61';
const CLIENT = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f62';

const trainer: UserPrincipal = {
  kind: 'user',
  userId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f60',
  tenantId: TENANT,
  roleIds: [],
  roleKeys: ['TRAINER'],
  permissions: new Set(['assessment:write']),
  isPlatform: false,
};

const link: LinkPrincipal = {
  kind: 'link',
  linkId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f63',
  linkVersion: 1,
  tenantId: TENANT,
  clientId: CLIENT,
  linkType: 'CLIENT',
  anamnesisId: null,
  scopes: ['assessments:view'],
  consentGiven: true,
};

interface FakeClientRow {
  deletedAt: Date | null;
  entitlements: { feature: 'POSTURE_ASSESSMENT' | 'SKINFOLD_ASSESSMENT'; enabled: boolean }[];
}

function guardWith(rows: Record<string, FakeClientRow>, feature: string | undefined) {
  const queried: { tenantId: string; clientId: string }[] = [];
  let currentTenant = '';
  const db = {
    client: {
      findUnique: ({ where }: { where: { id: string } }) => {
        queried.push({ tenantId: currentTenant, clientId: where.id });
        return Promise.resolve(rows[`${currentTenant}:${where.id}`] ?? null);
      },
    },
  } as unknown as TenantTx;
  const prisma = {
    forTenant: (tenantId: string) => {
      currentTenant = tenantId;
      return db;
    },
    current: () => db,
  } as unknown as PrismaService;
  const reflector = { getAllAndOverride: () => feature } as unknown as Reflector;
  const guard = new EntitlementsGuard(reflector, new EntitlementsService(prisma), prisma);
  return { guard, queried };
}

function contextOf(principal: Principal | undefined, params: Record<string, string>) {
  return {
    getHandler: () => undefined,
    getClass: () => undefined,
    switchToHttp: () => ({ getRequest: () => ({ principal, params }) }),
  } as unknown as ExecutionContext;
}

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof DomainError) return `${error.status} ${error.code}`;
    throw error;
  }
  return 'ok';
}

describe('EntitlementsGuard (RN29)', () => {
  const on: FakeClientRow = {
    deletedAt: null,
    entitlements: [{ feature: 'SKINFOLD_ASSESSMENT', enabled: true }],
  };
  const off: FakeClientRow = {
    deletedAt: null,
    entitlements: [{ feature: 'SKINFOLD_ASSESSMENT', enabled: false }],
  };

  it('lets the route through without the decorator', async () => {
    const { guard, queried } = guardWith({}, undefined);
    expect(await guard.canActivate(contextOf(trainer, { id: CLIENT }))).toBe(true);
    expect(queried).toEqual([]);
  });

  it('reads :id for a trainer route and allows the flag on', async () => {
    const { guard, queried } = guardWith({ [`${TENANT}:${CLIENT}`]: on }, 'SKINFOLD_ASSESSMENT');
    expect(await guard.canActivate(contextOf(trainer, { id: CLIENT }))).toBe(true);
    expect(queried).toEqual([{ tenantId: TENANT, clientId: CLIENT }]);
  });

  it('answers 403 ENTITLEMENT_DISABLED when the flag is off or missing', async () => {
    const off403 = guardWith({ [`${TENANT}:${CLIENT}`]: off }, 'SKINFOLD_ASSESSMENT');
    expect(await codeOf(off403.guard.canActivate(contextOf(trainer, { id: CLIENT })))).toBe(
      '403 ENTITLEMENT_DISABLED',
    );
    const missing = guardWith(
      { [`${TENANT}:${CLIENT}`]: { deletedAt: null, entitlements: [] } },
      'POSTURE_ASSESSMENT',
    );
    expect(await codeOf(missing.guard.canActivate(contextOf(trainer, { id: CLIENT })))).toBe(
      '403 ENTITLEMENT_DISABLED',
    );
  });

  it('answers 404 for a client of another tenant or a deleted client', async () => {
    const other = guardWith({ [`other:${CLIENT}`]: on }, 'SKINFOLD_ASSESSMENT');
    expect(await codeOf(other.guard.canActivate(contextOf(trainer, { id: CLIENT })))).toBe(
      '404 NOT_FOUND',
    );
    const deleted = guardWith(
      { [`${TENANT}:${CLIENT}`]: { ...on, deletedAt: new Date() } },
      'SKINFOLD_ASSESSMENT',
    );
    expect(await codeOf(deleted.guard.canActivate(contextOf(trainer, { id: CLIENT })))).toBe(
      '404 NOT_FOUND',
    );
  });

  it('reads the client of the link principal', async () => {
    const { guard, queried } = guardWith({ [`${TENANT}:${CLIENT}`]: on }, 'SKINFOLD_ASSESSMENT');
    expect(await guard.canActivate(contextOf(link, {}))).toBe(true);
    expect(queried).toEqual([{ tenantId: TENANT, clientId: CLIENT }]);
  });

  it('rejects a missing principal, a user without a tenant, and a bad id', async () => {
    const { guard } = guardWith({}, 'SKINFOLD_ASSESSMENT');
    expect(await codeOf(guard.canActivate(contextOf(undefined, { id: CLIENT })))).toBe(
      '401 UNAUTHENTICATED',
    );
    expect(
      await codeOf(guard.canActivate(contextOf({ ...trainer, tenantId: null }, { id: CLIENT }))),
    ).toBe('403 FORBIDDEN');
    expect(await codeOf(guard.canActivate(contextOf(trainer, { id: 'nope' })))).toBe(
      '400 VALIDATION_FAILED',
    );
  });

  it('maps rows to the flags map with off as the default', () => {
    expect(toEntitlementsMap([])).toEqual({
      POSTURE_ASSESSMENT: false,
      SKINFOLD_ASSESSMENT: false,
    });
    expect(toEntitlementsMap([{ feature: 'POSTURE_ASSESSMENT', enabled: true }])).toEqual({
      POSTURE_ASSESSMENT: true,
      SKINFOLD_ASSESSMENT: false,
    });
  });

  it('exposes the metadata key for the decorator', () => {
    expect(REQUIRE_ENTITLEMENT_KEY).toBe('personallife:entitlement');
  });
});
