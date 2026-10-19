import { DEFAULT_PLAN_LIMITS, DEFAULT_PLAN_PRICES } from '@personallife/contracts';
import type { PlatformConfig } from '@personallife/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service';
import type { UserPrincipal } from '../authz/principal';
import {
  invalidPlatformConfigCounter,
  type PlatformConfigService,
} from '../common/platform-config.service';
import { PLATFORM_CONFIG_KEY } from '../common/platform-config.service';
import { ConfigService } from './config.service';
import type { PlatformPrisma } from './platform-prisma';

const ADMIN: UserPrincipal = {
  kind: 'user',
  userId: 'a3e1c2d4-0000-4000-8000-000000000009',
  tenantId: null,
  roleIds: [],
  roleKeys: ['PLATFORM_ADMIN'],
  permissions: new Set(['platform:config:manage']),
  isPlatform: true,
};

const STORED: PlatformConfig = {
  planLimits: { FREE: 5, START: 20, PRO: 60, STUDIO: null },
  termsVersion: '2026-10',
  planPrices: { FREE: 0, START: 4990, PRO: 9990, STUDIO: null },
};

/** A fake admin connection that keeps one `platform_config` row in memory. */
function setup(initial: unknown) {
  let stored: unknown = initial;
  const events: string[] = [];
  const tx = {
    $queryRaw: vi.fn(async () => {
      events.push('lock');
      return stored === undefined ? [] : [{ value: stored }];
    }),
    platformConfig: {
      upsert: vi.fn(async ({ update }: { update: { value: unknown } }) => {
        events.push('upsert');
        stored = update.value;
      }),
    },
  };
  const db = {
    $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
    platformConfig: {
      findUnique: vi.fn(async () =>
        stored === undefined ? null : { key: PLATFORM_CONFIG_KEY, value: stored },
      ),
    },
  };
  const record = vi.fn(async (_entry: unknown, client: unknown) => {
    events.push(client === tx ? 'audit-in-tx' : 'audit-outside');
    return { id: 'audit-1' };
  });
  const invalidate = vi.fn(() => events.push('invalidate'));
  const service = new ConfigService(
    { db } as unknown as PlatformPrisma,
    { record } as unknown as AuditService,
    { invalidate } as unknown as PlatformConfigService,
  );
  return { service, tx, record, invalidate, events, stored: () => stored };
}

afterEach(() => vi.restoreAllMocks());

describe('ConfigService (RN37, RN43)', () => {
  it('keeps the stored prices when the request has no planPrices', async () => {
    const { service, stored } = setup(STORED);
    const saved = await service.update(ADMIN, {
      planLimits: { ...STORED.planLimits, FREE: 3 },
      termsVersion: '2026-11',
    });
    expect(saved).toEqual({
      planLimits: { ...STORED.planLimits, FREE: 3 },
      termsVersion: '2026-11',
      planPrices: STORED.planPrices,
    });
    expect(stored()).toEqual(saved);
  });

  it('changes the prices when the request has planPrices, and writes the old and new values to the audit', async () => {
    const { service, record } = setup(STORED);
    const planPrices = { FREE: 0, START: 5990, PRO: null, STUDIO: 29_990 };
    const saved = await service.update(ADMIN, { ...STORED, planPrices });
    expect(saved.planPrices).toEqual(planPrices);
    const entry = record.mock.calls[0]![0] as { action: string; actorId: string; reason: string };
    expect(entry).toMatchObject({
      action: 'admin.config.change',
      actorId: ADMIN.userId,
      targetId: PLATFORM_CONFIG_KEY,
      tenantId: null,
    });
    expect(entry.reason).toContain('"START":4990');
    expect(entry.reason).toContain('"START":5990');
  });

  it('locks the row, writes, and audits in one transaction, then clears the cache', async () => {
    const { service, events } = setup(STORED);
    await service.update(ADMIN, { planLimits: STORED.planLimits, termsVersion: '2026-10' });
    expect(events).toEqual(['lock', 'upsert', 'audit-in-tx', 'invalidate']);
  });

  it('keeps the default prices for a row from before patch 2 (no planPrices)', async () => {
    const { service } = setup({ planLimits: STORED.planLimits, termsVersion: '2026-10' });
    const saved = await service.update(ADMIN, {
      planLimits: STORED.planLimits,
      termsVersion: '2026-10',
    });
    expect(saved.planPrices).toEqual(DEFAULT_PLAN_PRICES);
  });

  it('keeps the default prices when no row exists yet', async () => {
    const { service } = setup(undefined);
    await expect(service.get()).resolves.toEqual({
      planLimits: DEFAULT_PLAN_LIMITS,
      termsVersion: '2026-10',
      planPrices: DEFAULT_PLAN_PRICES,
    });
    const saved = await service.update(ADMIN, {
      planLimits: STORED.planLimits,
      termsVersion: 'v2',
    });
    expect(saved.planPrices).toEqual(DEFAULT_PLAN_PRICES);
  });

  it('reads an invalid row as the defaults and counts it (no silent failure)', async () => {
    const add = vi.spyOn(invalidPlatformConfigCounter, 'add');
    const { service } = setup({ planLimits: 'broken' });
    await expect(service.get()).resolves.toEqual({
      planLimits: DEFAULT_PLAN_LIMITS,
      termsVersion: '2026-10',
      planPrices: DEFAULT_PLAN_PRICES,
    });
    expect(add).toHaveBeenCalledWith(1);
  });
});
