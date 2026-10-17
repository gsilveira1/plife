import { DEFAULT_PLAN_LIMITS } from '@personallife/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../tenancy/prisma.service';
import { Clock } from './clock';
import {
  invalidPlatformConfigCounter,
  PLATFORM_CONFIG_TTL_MS,
  PlatformConfigService,
} from './platform-config.service';

const VALID = {
  planLimits: { FREE: 3, START: 20, PRO: 60, STUDIO: null },
  termsVersion: '2026-11',
};

function setup(rows: unknown[]) {
  const findUnique = vi.fn(async () => {
    const next = rows.length > 1 ? rows.shift() : rows[0];
    if (next instanceof Error) throw next;
    return next === undefined ? null : { key: 'default', value: next };
  });
  const prisma = { base: { platformConfig: { findUnique } } } as unknown as PrismaService;
  const clock = new Clock();
  let now = new Date('2026-10-17T12:00:00Z').getTime();
  vi.spyOn(clock, 'now').mockImplementation(() => new Date(now));
  const service = new PlatformConfigService(prisma, clock);
  return { service, findUnique, advance: (ms: number) => (now += ms) };
}

afterEach(() => vi.restoreAllMocks());

describe('PlatformConfigService (RN37, review finding A5)', () => {
  it('reads the plan limits and the terms version of the row', async () => {
    const { service } = setup([VALID]);
    await expect(service.get()).resolves.toEqual(VALID);
    await expect(service.planLimitOf('FREE')).resolves.toBe(3);
    await expect(service.planLimitOf('STUDIO')).resolves.toBeNull();
  });

  it('reads the database one time in the TTL and again after the TTL', async () => {
    const { service, findUnique, advance } = setup([VALID]);
    await service.get();
    await service.get();
    await service.planLimitOf('PRO');
    expect(findUnique).toHaveBeenCalledTimes(1);
    advance(PLATFORM_CONFIG_TTL_MS + 1);
    await service.get();
    expect(findUnique).toHaveBeenCalledTimes(2);
  });

  it('shares one read between parallel callers', async () => {
    const { service, findUnique } = setup([VALID]);
    await Promise.all([service.get(), service.get(), service.get()]);
    expect(findUnique).toHaveBeenCalledTimes(1);
  });

  it('reads the database again after invalidate()', async () => {
    const { service, findUnique } = setup([VALID, { ...VALID, termsVersion: '2026-12' }]);
    expect((await service.get()).termsVersion).toBe('2026-11');
    service.invalidate();
    expect((await service.get()).termsVersion).toBe('2026-12');
    expect(findUnique).toHaveBeenCalledTimes(2);
  });

  it('applies the defaults without a terms version when the row is missing, with no warning', async () => {
    const counter = vi.spyOn(invalidPlatformConfigCounter, 'add');
    const { service } = setup([undefined]);
    await expect(service.get()).resolves.toEqual({
      planLimits: DEFAULT_PLAN_LIMITS,
      termsVersion: null,
    });
    expect(counter).not.toHaveBeenCalled();
  });

  it('applies the defaults and counts the failure when the row is invalid', async () => {
    const counter = vi.spyOn(invalidPlatformConfigCounter, 'add');
    const { service } = setup([{ planLimits: { FREE: 'x' }, termsVersion: '2026-11' }]);
    await expect(service.get()).resolves.toEqual({
      planLimits: DEFAULT_PLAN_LIMITS,
      termsVersion: null,
    });
    await expect(service.planLimitOf('PRO')).resolves.toBe(DEFAULT_PLAN_LIMITS.PRO);
    expect(counter).toHaveBeenCalledTimes(1);
  });

  it('does not keep a failed read: the error goes to the caller and the next call reads again', async () => {
    const { service, findUnique } = setup([new Error('connection refused'), VALID]);
    await expect(service.get()).rejects.toThrow('connection refused');
    await expect(service.get()).resolves.toEqual(VALID);
    expect(findUnique).toHaveBeenCalledTimes(2);
  });
});
