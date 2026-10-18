import { DEFAULT_PLAN_LIMITS, DEFAULT_PLAN_PRICES } from '@personallife/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { UserPrincipal } from '../authz/principal';
import { ForbiddenError } from '../common/errors/domain-error';
import type {
  EffectivePlatformConfig,
  PlatformConfigService,
} from '../common/platform-config.service';
import type { PrismaService } from '../tenancy/prisma.service';
import { missingTenantCounter, PlatformPlansService } from './platform-plans.service';

const TENANT = '0b6f1d1c-6d2a-4f5e-9a1b-2c3d4e5f6a7b';

const CONFIG: EffectivePlatformConfig = {
  planLimits: { FREE: 5, START: 20, PRO: 60, STUDIO: null },
  termsVersion: '2026-10',
  planPrices: { FREE: 0, START: 4990, PRO: 9990, STUDIO: null },
};

function user(tenantId: string | null): UserPrincipal {
  return {
    kind: 'user',
    userId: 'a3e1c2d4-0000-4000-8000-000000000001',
    tenantId,
    roleIds: [],
    roleKeys: ['TRAINER'],
    permissions: new Set(['tenant:read']),
    isPlatform: tenantId === null,
  };
}

function setup(tenantRow: { plan: string } | null, config: EffectivePlatformConfig = CONFIG) {
  const findUnique = vi.fn(async () => tenantRow);
  const forTenant = vi.fn(() => ({ tenant: { findUnique } }));
  const prisma = { forTenant } as unknown as PrismaService;
  const get = vi.fn(async () => config);
  const platformConfig = { get } as unknown as PlatformConfigService;
  return { service: new PlatformPlansService(prisma, platformConfig), forTenant, findUnique, get };
}

afterEach(() => vi.restoreAllMocks());

describe('PlatformPlansService (RN43)', () => {
  it('answers the four plans in order with the limits, the prices, and the plan of the tenant', async () => {
    const { service, forTenant, findUnique } = setup({ plan: 'START' });
    await expect(service.catalog(user(TENANT))).resolves.toEqual({
      plans: [
        { plan: 'FREE', clientLimit: 5, priceCents: 0 },
        { plan: 'START', clientLimit: 20, priceCents: 4990 },
        { plan: 'PRO', clientLimit: 60, priceCents: 9990 },
        { plan: 'STUDIO', clientLimit: null, priceCents: null },
      ],
      currentPlan: 'START',
    });
    // The read of the plan uses the tenant of the session only.
    expect(forTenant).toHaveBeenCalledWith(TENANT);
    expect(findUnique).toHaveBeenCalledWith({ where: { id: TENANT }, select: { plan: true } });
  });

  it('answers the default prices when the config has no prices', async () => {
    const { service } = setup(
      { plan: 'FREE' },
      {
        planLimits: { ...DEFAULT_PLAN_LIMITS },
        termsVersion: null,
        planPrices: { ...DEFAULT_PLAN_PRICES },
      },
    );
    const catalog = await service.catalog(user(TENANT));
    expect(catalog.plans.map((p) => p.priceCents)).toEqual([0, null, null, null]);
    expect(catalog.currentPlan).toBe('FREE');
  });

  it('refuses a platform user without a tenant with 403 and reads nothing', async () => {
    const { service, forTenant, get } = setup({ plan: 'FREE' });
    const error = await service.catalog(user(null)).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ForbiddenError);
    expect((error as ForbiddenError).status).toBe(403);
    expect(forTenant).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
  });

  it('refuses a session tenant that the database does not have, and counts it', async () => {
    const add = vi.spyOn(missingTenantCounter, 'add');
    const { service } = setup(null);
    await expect(service.catalog(user(TENANT))).rejects.toBeInstanceOf(ForbiddenError);
    expect(add).toHaveBeenCalledWith(1);
  });
});
