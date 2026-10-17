import { Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { isLocked } from '../common/attempt-lock';
import type { LockPolicy } from '../common/attempt-lock';
import { Clock } from '../common/clock';
import { UnauthenticatedError } from '../common/errors/domain-error';
import type { User } from '../generated/prisma/client';
import { PrismaService } from '../tenancy/prisma.service';
import { getLogger } from '../telemetry/logger';
import { accountLockedError } from './account-locked';
import { MfaService } from './mfa.service';

/** Review finding S4: five wrong TOTP codes lock the MFA check of the user for 15 minutes. */
export const MFA_LOCK_POLICY: LockPolicy = { maxFailures: 5, lockMs: 15 * 60 * 1000 };

export type MfaUserState = Pick<
  User,
  'id' | 'mfaSecretCiphertext' | 'failedMfaAttempts' | 'mfaLockedUntil' | 'mfaLastTimeStep'
>;

interface Reservation {
  failedAttempts: number;
  lockedUntil: Date | null;
}

/**
 * The TOTP check of `mfa/verify` and `mfa/enable`. Same pattern as the login lockout:
 * 1. Reserve an attempt atomically (the counter increments and locks at the limit).
 * 2. Verify the code. A step that is not later than the last accepted step is refused (replay).
 * 3. On success, consume the step and reset the counter in one conditional update.
 */
@Injectable()
export class MfaChallengeService {
  private readonly logger = getLogger('auth.mfa');

  constructor(
    private readonly prisma: PrismaService,
    private readonly mfa: MfaService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  /** Resolves when the code is accepted. Throws `ACCOUNT_LOCKED` (429) or `MFA_INVALID` (401). */
  async check(user: MfaUserState, code: string): Promise<void> {
    const now = this.clock.now();
    if (!user.mfaSecretCiphertext)
      throw new UnauthenticatedError('MFA is not enabled', 'MFA_INVALID');
    if (isLocked({ failedAttempts: user.failedMfaAttempts, lockedUntil: user.mfaLockedUntil }, now))
      throw accountLockedError(user.mfaLockedUntil, now);

    const reserved = await this.reserve(user.id, now);
    if (!reserved) {
      const fresh = await this.prisma.base.user.findUniqueOrThrow({
        where: { id: user.id },
        select: { mfaLockedUntil: true },
      });
      throw accountLockedError(fresh.mfaLockedUntil, now);
    }

    const secret = this.mfa.decryptSecret(user.id, user.mfaSecretCiphertext);
    const result = await this.mfa.verifyCode(secret, code, now, user.mfaLastTimeStep);
    if (result.valid && (await this.consume(user.id, result.timeStep, now))) return;

    await this.audit.record({
      tenantId: null,
      actorType: 'USER',
      actorId: user.id,
      action: 'auth.mfa_failed',
    });
    if (isLocked(reserved, now)) {
      await this.audit.record({
        tenantId: null,
        actorType: 'USER',
        actorId: user.id,
        action: 'auth.mfa_locked',
      });
      this.logger.warn({ userId: user.id }, 'MFA locked after repeated failures');
      throw accountLockedError(reserved.lockedUntil, now);
    }
    throw new UnauthenticatedError('Invalid MFA code', 'MFA_INVALID');
  }

  /** Atomic reserve: increments the counter and locks at the limit. Returns null when MFA is locked. */
  private async reserve(userId: string, now: Date): Promise<Reservation | null> {
    const lockUntil = new Date(now.getTime() + MFA_LOCK_POLICY.lockMs);
    const rows = await this.prisma.base.$queryRaw<
      { failedMfaAttempts: number; mfaLockedUntil: Date | null }[]
    >`
      UPDATE "users"
      SET "failedMfaAttempts" = CASE WHEN "mfaLockedUntil" IS NOT NULL THEN 1 ELSE "failedMfaAttempts" + 1 END,
          "mfaLockedUntil" = CASE
            WHEN (CASE WHEN "mfaLockedUntil" IS NOT NULL THEN 1 ELSE "failedMfaAttempts" + 1 END) >= ${MFA_LOCK_POLICY.maxFailures}
            THEN ${lockUntil}::timestamptz ELSE NULL END,
          "updatedAt" = ${now}::timestamptz
      WHERE id = ${userId}::uuid AND ("mfaLockedUntil" IS NULL OR "mfaLockedUntil" <= ${now}::timestamptz)
      RETURNING "failedMfaAttempts", "mfaLockedUntil"`;
    const row = rows[0];
    if (!row) return null;
    return { failedAttempts: row.failedMfaAttempts, lockedUntil: row.mfaLockedUntil };
  }

  /**
   * Records the accepted step and resets the counter. The condition on the step makes two parallel
   * uses of one code give one success only. Returns false when a different request used the step first.
   */
  private async consume(userId: string, timeStep: number, now: Date): Promise<boolean> {
    const rows = await this.prisma.base.$queryRaw<{ id: string }[]>`
      UPDATE "users"
      SET "mfaLastTimeStep" = ${timeStep}, "failedMfaAttempts" = 0, "mfaLockedUntil" = NULL,
          "updatedAt" = ${now}::timestamptz
      WHERE id = ${userId}::uuid AND ("mfaLastTimeStep" IS NULL OR "mfaLastTimeStep" < ${timeStep})
      RETURNING id`;
    return rows.length > 0;
  }
}
