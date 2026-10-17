import { describe, expect, it } from 'vitest';
import { ClientPolicy, PolicyService } from './policies';
import type { UserPrincipal } from './principal';

function user(permissions: string[], userId = 'u1'): UserPrincipal {
  return {
    kind: 'user',
    userId,
    tenantId: 't1',
    roleIds: [],
    roleKeys: [],
    permissions: new Set(permissions),
    isPlatform: false,
  };
}

describe('ClientPolicy (:own against :tenant)', () => {
  it('lets the owner of the tenant read and write every client', () => {
    const owner = user(['client:read:tenant', 'client:write']);
    expect(ClientPolicy.canRead(owner, { trainerId: 'other' })).toBe(true);
    expect(ClientPolicy.canWrite(owner, { trainerId: 'other' })).toBe(true);
  });

  it('lets a trainer read and write only the own clients', () => {
    const trainer = user(['client:read:own', 'client:write']);
    expect(ClientPolicy.canRead(trainer, { trainerId: 'u1' })).toBe(true);
    expect(ClientPolicy.canRead(trainer, { trainerId: 'other' })).toBe(false);
    expect(ClientPolicy.canWrite(trainer, { trainerId: 'u1' })).toBe(true);
    expect(ClientPolicy.canWrite(trainer, { trainerId: 'other' })).toBe(false);
  });

  it('denies a user without the permission', () => {
    const nobody = user([]);
    expect(ClientPolicy.canRead(nobody, { trainerId: 'u1' })).toBe(false);
    expect(ClientPolicy.canWrite(nobody, { trainerId: 'u1' })).toBe(false);
  });

  it('PolicyService throws 403 with the FORBIDDEN code', () => {
    const service = new PolicyService();
    expect(() =>
      service.requireClientWrite(user(['client:write']), { trainerId: 'other' }),
    ).toThrowError(/responsibility/);
    expect(() => service.require(user([]), 'link:create')).toThrowError(/link:create/);
  });
});
