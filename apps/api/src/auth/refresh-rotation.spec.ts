import { describe, expect, it } from 'vitest';
import { classifyRefreshToken } from './refresh-rotation';

const now = new Date('2026-10-17T10:00:00.000Z');
const later = new Date('2026-11-17T10:00:00.000Z');
const earlier = new Date('2026-10-01T10:00:00.000Z');

describe('refresh token rotation', () => {
  it('accepts a live token', () => {
    expect(
      classifyRefreshToken({ expiresAt: later, revokedAt: null, replacedById: null }, now),
    ).toBe('ok');
  });

  it('detects reuse of a rotated token', () => {
    expect(
      classifyRefreshToken({ expiresAt: later, revokedAt: now, replacedById: 'next' }, now),
    ).toBe('reused');
  });

  it('detects reuse of a revoked token', () => {
    expect(
      classifyRefreshToken({ expiresAt: later, revokedAt: earlier, replacedById: null }, now),
    ).toBe('reused');
  });

  it('rejects an expired token', () => {
    expect(
      classifyRefreshToken({ expiresAt: earlier, revokedAt: null, replacedById: null }, now),
    ).toBe('expired');
  });
});
