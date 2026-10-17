import { describe, expect, it } from 'vitest';
import { canActivateClient } from './plan-limit';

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
