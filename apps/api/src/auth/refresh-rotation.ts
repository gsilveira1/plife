/**
 * Pure classification of a presented refresh token (section 7.5).
 * A token that was already rotated or revoked means reuse: the whole family must be revoked.
 */
export interface RefreshTokenRow {
  expiresAt: Date;
  revokedAt: Date | null;
  replacedById: string | null;
}

export type RefreshVerdict = 'ok' | 'reused' | 'expired';

export function classifyRefreshToken(row: RefreshTokenRow, now: Date): RefreshVerdict {
  if (row.revokedAt !== null || row.replacedById !== null) return 'reused';
  if (row.expiresAt.getTime() <= now.getTime()) return 'expired';
  return 'ok';
}
