import { Injectable } from '@nestjs/common';
import type { PendingRegistration } from '../generated/prisma/client';
import { PrismaService } from '../tenancy/prisma.service';
import type { TenantTx } from '../tenancy/prisma.service';

/** The sign-up data that waits for the e-mail confirmation (review S8, section 16.4). */
export interface PendingRegistrationInput {
  email: string;
  name: string;
  /** argon2id hash, as `User.passwordHash`. */
  passwordHash: string;
  tenantName: string | null;
  acceptedTermsVersion: string;
}

/**
 * Data access of `pending_registrations`. It is a platform table (no tenant, no RLS), so the base client
 * reads and writes it. The table holds personal data (e-mail and name): the daily job
 * `registrations.purge` deletes the expired rows.
 */
@Injectable()
export class PendingRegistrationsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Writes the sign-up of `input.email` and returns the id of the row. The id is stable for one e-mail, so
   * that the 15-minute window of `auth.mail` limits the confirmation e-mails for each person.
   * - A new e-mail inserts a row.
   * - A second sign-up of the same e-mail replaces the data (the last sign-up wins) and extends the expiry.
   *   An open token stays valid, because the window of `auth.mail` can skip the next e-mail. The token of an
   *   expired row is removed first, so that an old link does not become valid again.
   */
  async upsert(input: PendingRegistrationInput, now: Date, expiresAt: Date): Promise<string> {
    await this.prisma.base.pendingRegistration.updateMany({
      where: { email: input.email, expiresAt: { lte: now }, tokenHash: { not: null } },
      data: { tokenHash: null },
    });
    const row = await this.prisma.base.pendingRegistration.upsert({
      where: { email: input.email },
      create: { ...input, expiresAt },
      update: { ...input, expiresAt },
      select: { id: true },
    });
    return row.id;
  }

  /**
   * Writes the hash of a new confirmation token on an open row. Returns the e-mail and the name, or `null`
   * when the row is gone or expired. A new token replaces the token of an earlier e-mail.
   */
  async issueToken(
    id: string,
    tokenHash: string,
    now: Date,
  ): Promise<{ email: string; name: string } | null> {
    const updated = await this.prisma.base.pendingRegistration.updateMany({
      where: { id, expiresAt: { gt: now } },
      data: { tokenHash },
    });
    if (updated.count !== 1) return null;
    return this.prisma.base.pendingRegistration.findFirst({
      where: { id, tokenHash },
      select: { email: true, name: true },
    });
  }

  /** The open row of a token hash, or `null` for a used, expired, or unknown token. */
  findOpenByTokenHash(tokenHash: string, now: Date): Promise<PendingRegistration | null> {
    return this.prisma.base.pendingRegistration.findFirst({
      where: { tokenHash, expiresAt: { gt: now } },
    });
  }

  /**
   * Atomic claim (single use): deletes the row only when it still has this token and is open. Two
   * concurrent confirmations of one token cannot both get the count 1.
   */
  async claim(tx: TenantTx, row: PendingRegistration, now: Date): Promise<boolean> {
    const deleted = await tx.pendingRegistration.deleteMany({
      where: { id: row.id, tokenHash: row.tokenHash, expiresAt: { gt: now } },
    });
    return deleted.count === 1;
  }

  /** The daily purge (idempotent): deletes the rows that expired before `now`. Returns the count. */
  async purgeExpired(now: Date): Promise<number> {
    const deleted = await this.prisma.base.pendingRegistration.deleteMany({
      where: { expiresAt: { lte: now } },
    });
    return deleted.count;
  }
}
