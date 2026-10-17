import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { Clock } from '../common/clock';
import { UnauthenticatedError } from '../common/errors/domain-error';
import { APP_CONFIG } from '../config/app-config';
import type { AppConfig } from '../config/app-config';
import { randomToken, sha256Hex } from '../crypto/crypto.service';
import { PrismaService } from '../tenancy/prisma.service';
import { getLogger } from '../telemetry/logger';
import { classifyRefreshToken } from './refresh-rotation';

export interface IssuedRefreshToken {
  token: string;
  expiresAt: Date;
}

/** Opaque rotating refresh tokens with family-based reuse detection. The database keeps the SHA-256 only. */
@Injectable()
export class RefreshTokenService {
  private readonly logger = getLogger('auth');

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private expiry(now: Date): Date {
    return new Date(now.getTime() + this.config.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
  }

  async issue(userId: string): Promise<IssuedRefreshToken> {
    const token = randomToken();
    const expiresAt = this.expiry(this.clock.now());
    await this.prisma.base.refreshToken.create({
      data: { userId, tokenHash: sha256Hex(token), familyId: randomUUID(), expiresAt },
    });
    return { token, expiresAt };
  }

  /** Rotates the presented token. Reuse revokes the family (outside the transaction, so the revoke persists) and fails with 401. */
  async rotate(presented: string): Promise<{ userId: string; next: IssuedRefreshToken }> {
    const now = this.clock.now();
    const hash = sha256Hex(presented);
    const row = await this.prisma.base.refreshToken.findUnique({ where: { tokenHash: hash } });
    if (!row) throw new UnauthenticatedError('Invalid refresh token');
    const verdict = classifyRefreshToken(row, now);
    if (verdict === 'reused') {
      await this.prisma.base.refreshToken.updateMany({
        where: { familyId: row.familyId, revokedAt: null },
        data: { revokedAt: now },
      });
      await this.audit.record({
        tenantId: null,
        actorType: 'USER',
        actorId: row.userId,
        action: 'auth.refresh_reuse_detected',
        targetId: row.familyId,
      });
      this.logger.warn(
        { userId: row.userId, familyId: row.familyId },
        'refresh token reuse detected: family revoked',
      );
      throw new UnauthenticatedError('Refresh token reuse detected');
    }
    if (verdict === 'expired') throw new UnauthenticatedError('Refresh token expired');

    return this.prisma.base.$transaction(async (tx) => {
      const nextId = randomUUID();
      const claimed = await tx.refreshToken.updateMany({
        where: { id: row.id, revokedAt: null, replacedById: null },
        data: { revokedAt: now, replacedById: nextId },
      });
      // Two concurrent refreshes with the same token: the second one loses the claim and is treated as reuse.
      if (claimed.count !== 1) throw new UnauthenticatedError('Refresh token reuse detected');
      const token = randomToken();
      const expiresAt = this.expiry(now);
      await tx.refreshToken.create({
        data: {
          id: nextId,
          userId: row.userId,
          tokenHash: sha256Hex(token),
          familyId: row.familyId,
          expiresAt,
        },
      });
      return { userId: row.userId, next: { token, expiresAt } };
    });
  }

  /** Revokes the family of the presented token (logout). Unknown tokens are ignored. */
  async revokeFamily(presented: string): Promise<void> {
    const row = await this.prisma.base.refreshToken.findUnique({
      where: { tokenHash: sha256Hex(presented) },
      select: { familyId: true },
    });
    if (!row) return;
    await this.prisma.base.refreshToken.updateMany({
      where: { familyId: row.familyId, revokedAt: null },
      data: { revokedAt: this.clock.now() },
    });
  }

  async revokeAllForUser(userId: string): Promise<void> {
    await this.prisma.base.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: this.clock.now() },
    });
  }
}
