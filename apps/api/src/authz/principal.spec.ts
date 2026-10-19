import { describe, expect, it } from 'vitest';
import { ForbiddenError } from '../common/errors/domain-error';
import { linkOf, tenantOf, userOf } from './principal';
import type { LinkPrincipal, RequestWithPrincipal, UserPrincipal } from './principal';

const user: UserPrincipal = {
  kind: 'user',
  userId: 'user-1',
  tenantId: 'tenant-1',
  roleIds: [],
  roleKeys: [],
  permissions: new Set(),
  isPlatform: false,
};

const link: LinkPrincipal = {
  kind: 'link',
  linkId: 'link-1',
  linkVersion: 1,
  tenantId: 'tenant-1',
  clientId: 'client-1',
  linkType: 'CLIENT',
  anamnesisId: null,
  scopes: [],
  consentGiven: true,
};

const requestOf = (principal?: UserPrincipal | LinkPrincipal) =>
  ({ principal }) as RequestWithPrincipal;

describe('principal helpers of the controllers (finding A10)', () => {
  it('gives the user of a user route, and fails loudly for another principal', () => {
    expect(userOf(requestOf(user))).toBe(user);
    expect(() => userOf(requestOf(link))).toThrow('User principal expected');
    expect(() => userOf(requestOf())).toThrow('User principal expected');
  });

  it('gives the link session of a link route, and fails loudly for another principal', () => {
    expect(linkOf(requestOf(link))).toBe(link);
    expect(() => linkOf(requestOf(user))).toThrow('Link principal expected');
  });

  it('gives the active tenant, and answers 403 for a platform user outside an impersonation', () => {
    expect(tenantOf(user)).toBe('tenant-1');
    expect(() => tenantOf({ ...user, tenantId: null })).toThrow(ForbiddenError);
  });
});
