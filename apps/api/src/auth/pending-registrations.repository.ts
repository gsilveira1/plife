import { Injectable } from '@nestjs/common';
import type { PendingRegistration } from '../generated/prisma/client';
import { PrismaService } from '../tenancy/prisma.service';
import type { TenantTx } from '../tenancy/prisma.service';

/**
 * The sign-up data that waits for the e-mail confirmation (review S8, section 16.4). Wave C: no password.
 * The person chooses the password on the confirmation page.
 */
export interface PendingRegistrationInput {
  email: string;
  name: string;
  tenantName: string | null;
  acceptedTermsVersion: string;
}

/** The row of a sign-up, read by the confirmation and by the preview of the confirmation page. */
export type OpenPendingRegistration = Pick<
  PendingRegistration,
  'id' | 'email' | 'name' | 'tenantName' | 'acceptedTermsVersion'
>;

const OPEN_ROW_FIELDS = {
  id: true,
  email: true,
  name: true,
  tenantName: true,
  acceptedTermsVersion: true,
} as const;

/** A token hash matches the current token or the token of the earlier e-mail (P2-A5). */
function tokenMatch(tokenHash: string) {
  return [{ tokenHash }, { previousTokenHash: tokenHash }];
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
   * Records the sign-up of `input.email` and returns the id of the row, or null when the row went away
   * at the same time (a confirmation). The id is stable for one e-mail, so that the 15-minute window of
   * `auth.mail` limits the confirmation e-mails for each person.
   * - A new e-mail inserts a row.
   * - P2-S1: an open row does not change. A second sign-up cannot replace the data of the first sign-up,
   *   and it does not extend the time that the personal data stays (LGPD). The caller only sends the
   *   e-mail again.
   * - An expired row (the purge did not delete it yet) takes the new data and a new expiry. Its tokens are
   *   removed, so that an old link does not become valid again.
   * Each step is one atomic statement, so two concurrent sign-ups of one e-mail make one row.
   */
  async record(
    input: PendingRegistrationInput,
    now: Date,
    expiresAt: Date,
  ): Promise<string | null> {
    await this.prisma.base.pendingRegistration.createMany({
      data: [{ ...input, expiresAt }],
      skipDuplicates: true,
    });
    await this.prisma.base.pendingRegistration.updateMany({
      where: { email: input.email, expiresAt: { lte: now } },
      data: { ...input, expiresAt, tokenHash: null, previousTokenHash: null },
    });
    const row = await this.prisma.base.pendingRegistration.findUnique({
      where: { email: input.email },
      select: { id: true },
    });
    return row?.id ?? null;
  }

  /**
   * P2-A5: writes the hash of a new confirmation token on an open row and keeps the hash of the earlier
   * token in `previousTokenHash`, so that the link of the earlier e-mail stays valid. Returns the e-mail,
   * or null when the row is gone or expired. The row lock makes the move of the two hashes atomic.
   */
  async rotateToken(id: string, tokenHash: string, now: Date): Promise<{ email: string } | null> {
    return this.prisma.base.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "pending_registrations" WHERE "id" = ${id}::uuid FOR UPDATE`;
      const row = await tx.pendingRegistration.findFirst({
        where: { id, expiresAt: { gt: now } },
        select: { email: true, tokenHash: true },
      });
      if (!row) return null;
      await tx.pendingRegistration.update({
        where: { id },
        data: { tokenHash, previousTokenHash: row.tokenHash },
      });
      return { email: row.email };
    });
  }

  /**
   * The e-mail of a new token was not delivered: the earlier token becomes the current token again. It
   * changes nothing when a newer token replaced `tokenHash` in the meantime.
   */
  async restoreToken(id: string, tokenHash: string): Promise<void> {
    await this.prisma.base.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "pending_registrations" WHERE "id" = ${id}::uuid FOR UPDATE`;
      const row = await tx.pendingRegistration.findFirst({
        where: { id, tokenHash },
        select: { previousTokenHash: true },
      });
      if (!row) return;
      await tx.pendingRegistration.update({
        where: { id },
        data: { tokenHash: row.previousTokenHash, previousTokenHash: null },
      });
    });
  }

  /** The open row of a token hash, or `null` for a used, expired, or unknown token. */
  findOpenByTokenHash(tokenHash: string, now: Date): Promise<OpenPendingRegistration | null> {
    return this.prisma.base.pendingRegistration.findFirst({
      where: { OR: tokenMatch(tokenHash), expiresAt: { gt: now } },
      select: OPEN_ROW_FIELDS,
    });
  }

  /**
   * Atomic claim (single use): deletes the row only when it still has this token and is open. Two
   * concurrent confirmations of one token cannot both get the count 1. The claim is in the transaction
   * of the account, so a failure after the claim keeps the row and the link.
   */
  async claim(tx: TenantTx, id: string, tokenHash: string, now: Date): Promise<boolean> {
    const deleted = await tx.pendingRegistration.deleteMany({
      where: { id, OR: tokenMatch(tokenHash), expiresAt: { gt: now } },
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
