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
import { hashLinkToken } from './link-token';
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

describe('MagicLinksService.unlock (RN14, RN15)', () => {
  const TOKEN = 'plain-link-token';
  const LOCK_END = new Date(NOW.getTime() + 15 * 60 * 1000);

  function unlockSetup(
    options: {
      resolved?: boolean;
      tokenHash?: string;
      pinHash?: string | null;
      failedAttempts?: number;
      lockedUntil?: Date | null;
      reserve?: { pinFailedAttempts: number; pinLockedUntil: Date | null } | null;
      valid?: boolean;
    } = {},
  ) {
    const client = {
      id: CLIENT,
      tenantId: TENANT,
      trainerId: 'trainer-1',
      name: '  Ana Maria ',
      modality: 'HYBRID',
      status: 'ACTIVE',
      deletedAt: null,
      pinHash: options.pinHash === undefined ? 'argon-hash' : options.pinHash,
      pinFailedAttempts: options.failedAttempts ?? 0,
      pinLockedUntil: options.lockedUntil ?? null,
      consentAt: NOW,
      consentTermsVersion: '2026-10',
    };
    const link = {
      ...linkRow(null),
      tokenHash: options.tokenHash ?? hashLinkToken(TOKEN),
      client,
    };
    const reserveRow =
      options.reserve === undefined
        ? { pinFailedAttempts: 1, pinLockedUntil: null }
        : options.reserve;
    const db = {
      magicLink: { findUnique: vi.fn(async () => link), update: vi.fn(async () => ({})) },
      client: {
        update: vi.fn(async () => ({})),
        findUniqueOrThrow: vi.fn(async () => ({ pinLockedUntil: LOCK_END })),
      },
      $queryRaw: vi.fn(async () => (reserveRow ? [reserveRow] : [])),
      $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(db)),
    };
    const base = {
      $queryRaw: vi.fn(async () =>
        options.resolved === false ? [] : [{ link_id: LINK, tenant_id: TENANT }],
      ),
      user: { findUnique: vi.fn(async () => ({ name: 'Trainer One' })) },
    };
    const passwords = {
      burn: vi.fn(async () => undefined),
      verify: vi.fn(async () => options.valid ?? true),
    };
    const tokens = {
      signLinkSession: vi.fn(async () => ({ token: 'session-jwt', expiresAt: LOCK_END })),
    };
    const audit = { record: vi.fn(async () => undefined) };
    const clock = new Clock();
    vi.spyOn(clock, 'now').mockReturnValue(NOW);
    const service = new MagicLinksService(
      { base, forTenant: () => db } as unknown as PrismaService,
      passwords as unknown as PasswordService,
      tokens as unknown as TokenService,
      audit as unknown as AuditService,
      new PolicyService(),
      clock,
      {} as AppConfig,
      {
        get: vi.fn(async () => ({ planLimits: {}, termsVersion: '2026-10' })),
      } as unknown as PlatformConfigService,
    );
    return { service, db, passwords, tokens, audit };
  }

  it.each([
    ['an unknown token', { resolved: false }, 'LINK_INVALID'],
    ['a token of a different link', { tokenHash: 'other-hash' }, 'LINK_INVALID'],
    ['a client without a PIN', { pinHash: null }, 'PIN_NOT_SET'],
    ['a locked client', { failedAttempts: 5, lockedUntil: LOCK_END }, 'PIN_LOCKED'],
    ['a lock set by a concurrent request', { reserve: null }, 'PIN_LOCKED'],
  ])('burns one PIN hash and does not verify the PIN for %s', async (_name, options, code) => {
    const { service, passwords, tokens } = unlockSetup(options);
    await expect(service.unlock(TOKEN, '123456')).rejects.toMatchObject({ code });
    expect(passwords.burn).toHaveBeenCalledTimes(1);
    expect(passwords.verify).not.toHaveBeenCalled();
    expect(tokens.signLinkSession).not.toHaveBeenCalled();
  });

  it('does not reserve an attempt for a locked client', async () => {
    const { service, db } = unlockSetup({ failedAttempts: 5, lockedUntil: LOCK_END });
    await expect(service.unlock(TOKEN, '123456')).rejects.toMatchObject({
      code: 'PIN_LOCKED',
      extensions: { retryAfterSeconds: 900 },
    });
    expect(db.$queryRaw).not.toHaveBeenCalled();
  });

  it('reads the fresh lock time when a concurrent request locked the client', async () => {
    const { service, db } = unlockSetup({ reserve: null });
    await expect(service.unlock(TOKEN, '123456')).rejects.toMatchObject({
      code: 'PIN_LOCKED',
      extensions: { retryAfterSeconds: 900 },
    });
    expect(db.client.findUniqueOrThrow).toHaveBeenCalledTimes(1);
  });

  it('gives the attempts that remain after a wrong PIN', async () => {
    const { service, passwords, audit } = unlockSetup({
      valid: false,
      reserve: { pinFailedAttempts: 4, pinLockedUntil: null },
    });
    await expect(service.unlock(TOKEN, '000000')).rejects.toMatchObject({
      code: 'PIN_INVALID',
      status: 401,
      extensions: { remainingAttempts: 1 },
    });
    expect(passwords.burn).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('locks the client and records the audit row at the fifth wrong PIN', async () => {
    const { service, audit } = unlockSetup({
      valid: false,
      reserve: { pinFailedAttempts: 5, pinLockedUntil: LOCK_END },
    });
    await expect(service.unlock(TOKEN, '000000')).rejects.toMatchObject({
      code: 'PIN_LOCKED',
      status: 429,
      extensions: { retryAfterSeconds: 900 },
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'link.pin_locked', actorId: LINK, targetId: CLIENT }),
    );
  });

  it('signs the session with the link version and resets the counter in one transaction', async () => {
    const { service, db, tokens, audit } = unlockSetup();
    const response = await service.unlock(TOKEN, '123456');
    expect(tokens.signLinkSession).toHaveBeenCalledWith(
      expect.objectContaining({ linkId: LINK, linkVersion: 2, clientId: CLIENT }),
      NOW,
    );
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(db.client.update).toHaveBeenCalledWith({
      where: { id: CLIENT },
      data: { pinFailedAttempts: 0, pinLockedUntil: null },
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'link.unlock' }),
      db,
    );
    expect(response).toMatchObject({
      sessionToken: 'session-jwt',
      expiresAt: LOCK_END.toISOString(),
      client: { firstName: 'Ana', modality: 'HYBRID' },
      consentRequired: false,
      trainerName: 'Trainer One',
    });
  });
});
