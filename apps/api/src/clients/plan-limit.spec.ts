import { describe, expect, it } from 'vitest';
import { canActivateClient, planLimitOf } from './plan-limit';

describe('canActivateClient (RN36)', () => {
  it('allows an activation below the limit', () => {
    expect(canActivateClient(0, 5)).toBe(true);
    expect(canActivateClient(4, 5)).toBe(true);
  });

  it('refuses an activation at or above the limit', () => {
    expect(canActivateClient(5, 5)).toBe(false);
    expect(canActivateClient(6, 5)).toBe(false);
  });

  it('a null limit means no limit', () => {
    expect(canActivateClient(10_000, null)).toBe(true);
  });

  it('a zero limit refuses every activation', () => {
    expect(canActivateClient(0, 0)).toBe(false);
  });
});

describe('planLimitOf (RN37)', () => {
  const config = {
    planLimits: { FREE: 3, START: 20, PRO: 60, STUDIO: null },
    termsVersion: '2026-10',
  };

  it('reads the limit of the plan from the platform configuration', () => {
    expect(planLimitOf(config, 'FREE')).toBe(3);
    expect(planLimitOf(config, 'STUDIO')).toBeNull();
  });

  it('falls back to the defaults of the contracts when the configuration is missing or invalid', () => {
    expect(planLimitOf(null, 'FREE')).toBe(5);
    expect(planLimitOf({ planLimits: { FREE: 'x' } }, 'PRO')).toBe(60);
    expect(planLimitOf(undefined, 'STUDIO')).toBeNull();
  });
});
