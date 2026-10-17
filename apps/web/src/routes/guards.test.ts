import { describe, expect, it } from 'vitest';
import { requireAuth, requirePermission, requirePlatform, safeNext } from './guards.ts';

const anonymous = { status: 'anonymous' as const, can: () => false, isPlatformMember: () => false };
const trainer = {
  status: 'authenticated' as const,
  can: (p: string) => p === 'client:read:own',
  isPlatformMember: () => false,
};
const admin = { status: 'authenticated' as const, can: () => true, isPlatformMember: () => true };

describe('route guards', () => {
  it('requireAuth redirects an anonymous user to login with the next path', () => {
    expect(requireAuth(anonymous, '/app/clients')).toEqual({
      allow: false,
      redirectTo: '/login?next=%2Fapp%2Fclients',
      reason: 'anonymous',
    });
    expect(requireAuth(trainer, '/app')).toEqual({ allow: true });
  });

  it('requireAuth treats the unknown status as not authenticated', () => {
    expect(requireAuth({ ...anonymous, status: 'unknown' }, '/app').allow).toBe(false);
  });

  it('requirePermission sends a user without the permission to the area home', () => {
    expect(requirePermission(trainer, '/app/clients', 'client:read:own', '/app')).toEqual({
      allow: true,
    });
    expect(requirePermission(trainer, '/app/x', 'platform:audit:read', '/app')).toEqual({
      allow: false,
      redirectTo: '/app',
      reason: 'forbidden',
    });
    expect(requirePermission(anonymous, '/app/x', 'client:read:own', '/app')).toMatchObject({
      reason: 'anonymous',
    });
  });

  it('requirePlatform allows only platform members', () => {
    expect(requirePlatform(admin, '/admin')).toEqual({ allow: true });
    expect(requirePlatform(trainer, '/admin')).toEqual({
      allow: false,
      redirectTo: '/app',
      reason: 'platform-only',
    });
  });

  it('safeNext rejects external and protocol-relative targets', () => {
    expect(safeNext('/app/clients', '/app')).toBe('/app/clients');
    expect(safeNext('//evil.com', '/app')).toBe('/app');
    expect(safeNext('https://evil.com', '/app')).toBe('/app');
    expect(safeNext(null, '/app')).toBe('/app');
    expect(safeNext('/app\\x', '/app')).toBe('/app');
  });
});
