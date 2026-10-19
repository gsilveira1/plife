import { DEFAULT_PLAN_LIMITS, DEFAULT_PLAN_PRICES } from '@personallife/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../tenancy/prisma.service';
import { Clock } from './clock';
import {
  invalidPlatformConfigCounter,
  PLATFORM_CONFIG_TTL_MS,
  PlatformConfigService,
  effectiveDefaults,
  parsePlatformConfig,
} from './platform-config.service';

const VALID = {
  planLimits: { FREE: 3, START: 20, PRO: 60, STUDIO: null },
  termsVersion: '2026-11',
};

/** Patch 2: a row without prices reads as the default prices. */
const VALID_READ = { ...VALID, planPrices: DEFAULT_PLAN_PRICES };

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
    await expect(service.get()).resolves.toEqual(VALID_READ);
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

  it('patch 2: reads the plan prices of the row', async () => {
    const planPrices = { FREE: 0, START: 4990, PRO: 9990, STUDIO: null };
    const { service } = setup([{ ...VALID, planPrices }]);
    await expect(service.get()).resolves.toEqual({ ...VALID, planPrices });
  });

  it('applies the defaults without a terms version when the row is missing, with no warning', async () => {
    const counter = vi.spyOn(invalidPlatformConfigCounter, 'add');
    const { service } = setup([undefined]);
    await expect(service.get()).resolves.toEqual({
      planLimits: DEFAULT_PLAN_LIMITS,
      termsVersion: null,
      planPrices: DEFAULT_PLAN_PRICES,
    });
    expect(counter).not.toHaveBeenCalled();
  });

  it('applies the defaults and counts the failure when the row is invalid', async () => {
    const counter = vi.spyOn(invalidPlatformConfigCounter, 'add');
    const { service } = setup([{ planLimits: { FREE: 'x' }, termsVersion: '2026-11' }]);
    await expect(service.get()).resolves.toEqual({
      planLimits: DEFAULT_PLAN_LIMITS,
      termsVersion: null,
      planPrices: DEFAULT_PLAN_PRICES,
    });
    await expect(service.planLimitOf('PRO')).resolves.toBe(DEFAULT_PLAN_LIMITS.PRO);
    expect(counter).toHaveBeenCalledTimes(1);
  });

  it('does not keep a failed read: the error goes to the caller and the next call reads again', async () => {
    const { service, findUnique } = setup([new Error('connection refused'), VALID]);
    await expect(service.get()).rejects.toThrow('connection refused');
    await expect(service.get()).resolves.toEqual(VALID_READ);
    expect(findUnique).toHaveBeenCalledTimes(2);
  });
});

describe('parsePlatformConfig (finding P2-A9: one parser)', () => {
  const logger = () => ({ error: vi.fn(), warn: vi.fn() });

  it('gives the defaults of the caller for a missing row and for an invalid row, with one error log', () => {
    const admin = () => ({ ...effectiveDefaults(), termsVersion: '2026-10' });
    const log = logger();
    expect(parsePlatformConfig(null, effectiveDefaults, log as never).termsVersion).toBeNull();
    expect(parsePlatformConfig(undefined, admin, log as never).termsVersion).toBe('2026-10');
    expect(log.error).not.toHaveBeenCalled();
    for (const defaults of [effectiveDefaults, admin]) {
      const invalid = logger();
      expect(parsePlatformConfig({ planLimits: 'x' }, defaults, invalid as never)).toEqual(
        defaults(),
      );
      expect(invalid.error).toHaveBeenCalledTimes(1);
      expect(invalid.warn).not.toHaveBeenCalled();
    }
  });

  it('gives the stored value of a valid row', () => {
    expect(parsePlatformConfig(VALID, effectiveDefaults, logger() as never)).toEqual(VALID_READ);
  });
});
