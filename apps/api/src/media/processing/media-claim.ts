import type { Prisma } from '../../generated/prisma/client';

/** The kinds that the worker processes. A YOUTUBE item is READY at once and has no file. */
export const PROCESSABLE_KINDS = ['IMAGE', 'VIDEO'] as const;

const MINUTE_MS = 60_000;

/** The time before which a PROCESSING claim is stale (the worker that held it stopped). */
export function staleBefore(now: Date, staleMinutes: number): Date {
  return new Date(now.getTime() - staleMinutes * MINUTE_MS);
}

/**
 * The condition of the atomic claim (CLAUDE.md 1.D): one conditional UPDATE moves the item to PROCESSING
 * only when it is PENDING, or PROCESSING with a stale claim. Two workers can run the UPDATE at the same
 * time; PostgreSQL gives the row to one of them, and the other updates zero rows.
 * The filter always names `tenantId` (null for the platform), so a payload with a wrong tenant claims nothing.
 */
export function claimWhere(
  mediaId: string,
  tenantId: string | null,
  now: Date,
  staleMinutes: number,
): Prisma.ExerciseMediaWhereInput {
  return {
    id: mediaId,
    tenantId,
    deletedAt: null,
    kind: { in: [...PROCESSABLE_KINDS] },
    OR: [
      { status: 'PENDING' },
      { status: 'PROCESSING', updatedAt: { lt: staleBefore(now, staleMinutes) } },
    ],
  };
}

/**
 * The condition of each write after the claim. The final write changes only an item that is still
 * PROCESSING, so it never replaces a READY or FAILED result. Two runs of one item (a stale claim taken
 * again) write the same content-addressed result, so the second write is harmless.
 */
export function claimedWhere(
  mediaId: string,
  tenantId: string | null,
): Prisma.ExerciseMediaWhereInput {
  return { id: mediaId, tenantId, status: 'PROCESSING' };
}

/** Why a job did not claim its item. Each case is a no-op for the job (idempotency). */
export type SkipReason = 'missing' | 'deleted' | 'not-processable' | 'ready' | 'failed' | 'busy';

export interface ClaimProbe {
  status: 'PENDING' | 'PROCESSING' | 'READY' | 'FAILED';
  kind: 'IMAGE' | 'VIDEO' | 'YOUTUBE';
  deletedAt: Date | null;
}

export function skipReasonOf(row: ClaimProbe | null): SkipReason {
  if (!row) return 'missing';
  if (row.deletedAt) return 'deleted';
  if (row.kind === 'YOUTUBE') return 'not-processable';
  if (row.status === 'READY') return 'ready';
  if (row.status === 'FAILED') return 'failed';
  // PROCESSING with a live claim. A PENDING row here lost the race to a different worker a moment ago.
  return 'busy';
}
