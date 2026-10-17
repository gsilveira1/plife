import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service';
import type { TokenService } from '../auth/token.service';
import { PolicyService } from '../authz/policies';
import { Clock } from '../common/clock';
import type { PlatformConfigService } from '../common/platform-config.service';
import type { AppConfig } from '../config/app-config';
import type { PasswordService } from '../crypto/password.service';
import type { PrismaService } from '../tenancy/prisma.service';
import { strictTenantDb } from '../__tests__/strict-tenant-db';
import { MagicLinksService } from './magic-links.service';

const TENANT = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f61';
const CLIENT = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f02';
const LINK = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f20';
const NOW = new Date('2026-10-17T12:00:00.000Z');

function linkRow(lastUsedAt: Date | null) {
  return {
    id: LINK,
    tenantId: TENANT,
    clientId: CLIENT,
    type: 'CLIENT',
    anamnesisId: null,
    version: 2,
    expiresAt: null,
    revokedAt: null,
    lastUsedAt,
    client: {
      id: CLIENT,
      status: 'ACTIVE',
      deletedAt: null,
      consentAt: NOW,
      consentTermsVersion: '2026-10',
    },
  };
}

function setup(lastUsedAt: Date | null) {
  const tx = {
    magicLink: {
      findUnique: vi.fn(async () => linkRow(lastUsedAt)),
      update: vi.fn(async () => ({})),
    },
  };
  const { db, transactions } = strictTenantDb(TENANT, tx);
  const clock = new Clock();
  vi.spyOn(clock, 'now').mockReturnValue(NOW);
  const platformConfig = {
    get: vi.fn(async () => ({ planLimits: {}, termsVersion: '2026-10' })),
  } as unknown as PlatformConfigService;
  const service = new MagicLinksService(
    { forTenant: () => db } as unknown as PrismaService,
    {} as PasswordService,
    {} as TokenService,
    {} as AuditService,
    new PolicyService(),
    clock,
    {} as AppConfig,
    platformConfig,
  );
  return { service, tx, transactions };
}

const claims = { sub: LINK, linkVersion: 2, tenantId: TENANT, clientId: CLIENT };

describe('MagicLinksService.loadSession (A4)', () => {
  it('reads the link and writes lastUsedAt in one transaction', async () => {
    const { service, tx, transactions } = setup(new Date(NOW.getTime() - 60 * 60 * 1000));
    const principal = await service.loadSession(claims);
    expect(transactions).toHaveBeenCalledTimes(1);
    expect(tx.magicLink.update).toHaveBeenCalledTimes(1);
    expect(principal).toMatchObject({ linkId: LINK, clientId: CLIENT, consentGiven: true });
  });

  it('does not write lastUsedAt when the last write is recent', async () => {
    const { service, tx, transactions } = setup(new Date(NOW.getTime() - 60 * 1000));
    await service.loadSession(claims);
    expect(transactions).toHaveBeenCalledTimes(1);
    expect(tx.magicLink.update).not.toHaveBeenCalled();
  });

  it('refuses a session of an old link version', async () => {
    const { service, tx } = setup(null);
    await expect(service.loadSession({ ...claims, linkVersion: 1 })).rejects.toMatchObject({
      code: 'LINK_REVOKED',
    });
    expect(tx.magicLink.update).not.toHaveBeenCalled();
  });
});
