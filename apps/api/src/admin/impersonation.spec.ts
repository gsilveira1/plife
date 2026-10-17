import { AccessTokenClaims } from '@personallife/contracts';
import { describe, expect, it } from 'vitest';
import { IMPERSONATION_TTL_SECONDS, buildImpersonationClaims } from './impersonation';

describe('impersonation claims (RN05)', () => {
  const now = new Date('2026-10-17T12:00:00.000Z');
  const claims = buildImpersonationClaims({
    adminUserId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f60',
    tenantId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f61',
    tenantOwnerRoleId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f62',
    auditId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f63',
    reason: 'Ticket 42: the trainer cannot see the client list',
    now,
  });

  it('carries the tenant, only the TENANT_OWNER role, and the audit id with the reason', () => {
    expect(claims.tenantId).toBe('6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f61');
    expect(claims.roleIds).toEqual(['6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f62']);
    expect(claims.impersonation).toEqual({
      auditId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f63',
      reason: 'Ticket 42: the trainer cannot see the client list',
      expiresAt: '2026-10-17T12:30:00.000Z',
    });
  });

  it('expires 30 minutes after issue', () => {
    expect(IMPERSONATION_TTL_SECONDS).toBe(1800);
    expect(claims.expiresAt.getTime() - now.getTime()).toBe(1800 * 1000);
  });

  it('matches the AccessTokenClaims contract once signed', () => {
    const parsed = AccessTokenClaims.safeParse({
      ...claims,
      iat: 1,
      exp: 2,
      iss: 'personallife',
      aud: 'personallife:user',
    });
    expect(parsed.success).toBe(true);
  });
});
