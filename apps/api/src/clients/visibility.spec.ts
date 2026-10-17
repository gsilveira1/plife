import { describe, expect, it } from 'vitest';
import type { UserPrincipal } from '../authz/principal';
import { listScope } from './visibility';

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

describe('listScope (:own against :tenant)', () => {
  it('the owner of the tenant sees every client, or one trainer when asked', () => {
    expect(listScope(user(['client:read:tenant']), undefined)).toEqual({
      trainerId: undefined,
      empty: false,
    });
    expect(listScope(user(['client:read:tenant']), 'u2')).toEqual({
      trainerId: 'u2',
      empty: false,
    });
  });

  it('a trainer sees only the own clients', () => {
    expect(listScope(user(['client:read:own']), undefined)).toEqual({
      trainerId: 'u1',
      empty: false,
    });
    expect(listScope(user(['client:read:own']), 'u1')).toEqual({ trainerId: 'u1', empty: false });
  });

  it('a trainer that asks for a colleague gets an empty list', () => {
    expect(listScope(user(['client:read:own']), 'u2')).toEqual({ trainerId: 'u1', empty: true });
  });
});
