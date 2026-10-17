import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service';
import type { Clock } from '../common/clock';
import { DomainError } from '../common/errors/domain-error';
import type { PrismaService } from '../tenancy/prisma.service';
import { MFA_LOCK_POLICY, MfaChallengeService } from './mfa-challenge.service';
import type { MfaUserState } from './mfa-challenge.service';
import type { MfaService } from './mfa.service';

const now = new Date('2026-10-17T10:00:00.000Z');
const STEP = 59_253_600;

function setup(options: {
  reserve: { failedMfaAttempts: number; mfaLockedUntil: Date | null } | null;
  valid: boolean;
  consumed?: boolean;
}) {
  const queryRaw = vi
    .fn()
    .mockResolvedValueOnce(options.reserve ? [options.reserve] : [])
    .mockResolvedValueOnce(options.consumed === false ? [] : [{ id: 'u1' }]);
  const prisma = {
    base: {
      $queryRaw: queryRaw,
      user: {
        findUniqueOrThrow: vi
          .fn()
          .mockResolvedValue({ mfaLockedUntil: new Date(now.getTime() + 60_000) }),
      },
    },
  } as unknown as PrismaService;
  const verifyCode = vi
    .fn()
    .mockResolvedValue(options.valid ? { valid: true, timeStep: STEP } : { valid: false });
  const mfa = {
    decryptSecret: vi.fn().mockReturnValue('SECRET'),
    verifyCode,
  } as unknown as MfaService;
  const record = vi.fn().mockResolvedValue(undefined);
  const audit = { record } as unknown as AuditService;
  const clock = { now: () => now } as Clock;
  return {
    service: new MfaChallengeService(prisma, mfa, audit, clock),
    queryRaw,
    verifyCode,
    record,
  };
}

const user: MfaUserState = {
  id: 'u1',
  mfaSecretCiphertext: new Uint8Array([1]),
  failedMfaAttempts: 0,
  mfaLockedUntil: null,
  mfaLastTimeStep: STEP - 1,
};

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof DomainError) return error.code;
    throw error;
  }
  return 'OK';
}

describe('MfaChallengeService (S4)', () => {
  it('locks after 5 failures for 15 minutes', () => {
    expect(MFA_LOCK_POLICY).toEqual({ maxFailures: 5, lockMs: 15 * 60_000 });
  });

  it('refuses a locked user before it reserves an attempt', async () => {
    const t = setup({ reserve: { failedMfaAttempts: 1, mfaLockedUntil: null }, valid: true });
    const locked = {
      ...user,
      failedMfaAttempts: 5,
      mfaLockedUntil: new Date(now.getTime() + 1000),
    };
    expect(await codeOf(t.service.check(locked, '123456'))).toBe('ACCOUNT_LOCKED');
    expect(t.queryRaw).not.toHaveBeenCalled();
    expect(t.verifyCode).not.toHaveBeenCalled();
  });

  it('refuses when the atomic reserve finds a lock (a parallel request locked it)', async () => {
    const t = setup({ reserve: null, valid: true });
    expect(await codeOf(t.service.check(user, '123456'))).toBe('ACCOUNT_LOCKED');
    expect(t.verifyCode).not.toHaveBeenCalled();
  });

  it('answers MFA_INVALID for a wrong code under the limit and audits the failure', async () => {
    const t = setup({ reserve: { failedMfaAttempts: 2, mfaLockedUntil: null }, valid: false });
    expect(await codeOf(t.service.check(user, '123456'))).toBe('MFA_INVALID');
    expect(t.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'auth.mfa_failed' }));
  });

  it('answers ACCOUNT_LOCKED for the wrong code that reaches the limit', async () => {
    const lockedUntil = new Date(now.getTime() + MFA_LOCK_POLICY.lockMs);
    const t = setup({
      reserve: { failedMfaAttempts: 5, mfaLockedUntil: lockedUntil },
      valid: false,
    });
    expect(await codeOf(t.service.check(user, '123456'))).toBe('ACCOUNT_LOCKED');
    expect(t.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'auth.mfa_locked' }));
  });

  it('verifies with the last used step, so that the same step is refused', async () => {
    const t = setup({ reserve: { failedMfaAttempts: 1, mfaLockedUntil: null }, valid: true });
    expect(await codeOf(t.service.check(user, '123456'))).toBe('OK');
    expect(t.verifyCode).toHaveBeenCalledWith('SECRET', '123456', now, STEP - 1);
    // Second raw query: consume the step and reset the counter.
    expect(t.queryRaw).toHaveBeenCalledTimes(2);
    expect(t.queryRaw.mock.calls[1]!.slice(1)).toContain(STEP);
  });

  it('answers MFA_INVALID when a parallel request consumed the same step first', async () => {
    const t = setup({
      reserve: { failedMfaAttempts: 1, mfaLockedUntil: null },
      valid: true,
      consumed: false,
    });
    expect(await codeOf(t.service.check(user, '123456'))).toBe('MFA_INVALID');
  });

  it('refuses a user without a secret', async () => {
    const t = setup({ reserve: { failedMfaAttempts: 1, mfaLockedUntil: null }, valid: true });
    expect(await codeOf(t.service.check({ ...user, mfaSecretCiphertext: null }, '1'))).toBe(
      'MFA_INVALID',
    );
    expect(t.queryRaw).not.toHaveBeenCalled();
  });
});
