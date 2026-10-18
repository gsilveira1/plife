import { Injectable } from '@nestjs/common';
import type { MediaFailReason, Plan } from '@personallife/contracts';
import type { ExerciseMedia, Prisma } from '../generated/prisma/client';
import type { TenantTx } from '../tenancy/prisma.service';

/** The owner filter of a query: the rows of one tenant, or the platform rows (`tenantId` null). */
type OwnerId = string | null;

/** The rows that a tenant sees (its own and the platform rows), or only the platform rows. */
function visibleTo(tenantId: OwnerId): Prisma.ExerciseMediaWhereInput {
  return { OR: tenantId === null ? [{ tenantId: null }] : [{ tenantId: null }, { tenantId }] };
}

/**
 * Queries of `exercise_media`. Each method takes the transaction of the scope: the tenant connection
 * (the extension and RLS add the tenant filter) or the admin connection (BYPASSRLS, so each query states
 * the owner filter itself).
 */
@Injectable()
export class ExerciseMediaRepository {
  /**
   * Serializes the writes of one owner until the end of the transaction (atomic check of RN36 and of the
   * quota). A transaction-level advisory lock works through PgBouncer in transaction mode.
   */
  async lockOwner(db: TenantTx, tenantId: OwnerId): Promise<void> {
    const key = `exercise-media:${tenantId ?? 'platform'}`;
    await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
  }

  /** The exercise if the owner can see it: own or platform for a tenant, platform only for the platform. */
  findTargetExercise(
    db: TenantTx,
    exerciseId: string,
    tenantId: OwnerId,
  ): Promise<{ id: string; tenantId: string | null } | null> {
    const owners = tenantId === null ? [{ tenantId: null }] : [{ tenantId: null }, { tenantId }];
    return db.exercise.findFirst({
      where: { id: exerciseId, OR: owners },
      select: { id: true, tenantId: true },
    });
  }

  /** RN36: the items of the owner for the exercise that are not deleted (all states). */
  countActive(db: TenantTx, exerciseId: string, tenantId: OwnerId): Promise<number> {
    return db.exerciseMedia.count({ where: { exerciseId, tenantId, deletedAt: null } });
  }

  /**
   * R-S3: the items of the tenant that wait for the worker or that the worker processes now. A deleted
   * item does not count: the worker skips it (the claim needs `deletedAt IS NULL`).
   */
  countInFlight(db: TenantTx, tenantId: string): Promise<number> {
    return db.exerciseMedia.count({
      where: { tenantId, deletedAt: null, status: { in: ['PENDING', 'PROCESSING'] } },
    });
  }

  async maxPosition(db: TenantTx, exerciseId: string, tenantId: OwnerId): Promise<number | null> {
    const result = await db.exerciseMedia.aggregate({
      where: { exerciseId, tenantId, deletedAt: null },
      _max: { position: true },
    });
    return result._max.position;
  }

  /**
   * Section 15.3 (orchestrator decision): the bytes in use. `bytes` holds the variant sum of a READY item
   * (the worker writes it) and the declared size of a PENDING or PROCESSING item (the API writes it).
   * Soft-deleted items and FAILED items do not count.
   */
  async usedBytes(db: TenantTx, tenantId: string): Promise<number> {
    const result = await db.exerciseMedia.aggregate({
      where: { tenantId, deletedAt: null, status: { not: 'FAILED' } },
      _sum: { bytes: true },
    });
    return result._sum.bytes ?? 0;
  }

  async planOf(db: TenantTx, tenantId: string): Promise<Plan | null> {
    const row = await db.tenant.findUnique({ where: { id: tenantId }, select: { plan: true } });
    return row?.plan ?? null;
  }

  create(db: TenantTx, data: Prisma.ExerciseMediaUncheckedCreateInput): Promise<ExerciseMedia> {
    return db.exerciseMedia.create({ data });
  }

  /** One row by id. Through the admin connection the row can belong to any owner: the policy checks it. */
  findById(db: TenantTx, mediaId: string): Promise<ExerciseMedia | null> {
    return db.exerciseMedia.findUnique({ where: { id: mediaId } });
  }

  /** The items of the exercise that are not deleted and that the owner sees, in display order. */
  listVisible(db: TenantTx, exerciseId: string, tenantId: OwnerId): Promise<ExerciseMedia[]> {
    return db.exerciseMedia.findMany({
      where: { exerciseId, deletedAt: null, ...visibleTo(tenantId) },
      orderBy: [{ position: 'asc' }, { id: 'asc' }],
    });
  }

  /** The ids of the items of the owner for the exercise that are not deleted. */
  async ownedIds(db: TenantTx, exerciseId: string, tenantId: OwnerId): Promise<string[]> {
    const rows = await db.exerciseMedia.findMany({
      where: { exerciseId, tenantId, deletedAt: null },
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  /** Sets the positions 0..n-1 in the order of `ids` (a maximum of 6 updates, in the caller transaction). */
  async setPositions(db: TenantTx, tenantId: OwnerId, ids: readonly string[]): Promise<void> {
    for (const [position, id] of ids.entries()) {
      await db.exerciseMedia.updateMany({ where: { id, tenantId }, data: { position } });
    }
  }

  /** `complete`: keeps the stored size, so the quota counts the real file and not the declared size. */
  async setUploadedBytes(db: TenantTx, mediaId: string, bytes: number): Promise<ExerciseMedia> {
    return db.exerciseMedia.update({ where: { id: mediaId }, data: { bytes } });
  }

  /** A refused upload: FAILED with a `MediaFailReason` code. `processedAt` starts the raw retention. */
  markFailed(
    db: TenantTx,
    mediaId: string,
    reason: MediaFailReason,
    now: Date,
  ): Promise<ExerciseMedia> {
    return db.exerciseMedia.update({
      where: { id: mediaId },
      data: { status: 'FAILED', failReason: reason, bytes: 0, processedAt: now },
    });
  }

  /** RN41 and section 15.3: soft delete. The worker deletes the objects after the retention. */
  softDelete(db: TenantTx, mediaId: string, now: Date): Promise<ExerciseMedia> {
    return db.exerciseMedia.update({ where: { id: mediaId }, data: { deletedAt: now } });
  }

  /**
   * R-S1: after the API deleted the raw object of a deleted item, the row forgets the key. The condition on
   * the key makes the write a no-op when a different writer changed the row in the meantime.
   */
  async clearRawKey(db: TenantTx, mediaId: string, rawKey: string): Promise<void> {
    await db.exerciseMedia.updateMany({ where: { id: mediaId, rawKey }, data: { rawKey: null } });
  }

  /**
   * The READY items that are not deleted for a set of exercises, in ONE query (no N+1). In a tenant
   * transaction the extension and RLS give the rows of the tenant and the platform rows only. The index
   * `exercise_media_exerciseId_tenantId_position_idx` serves the `exerciseId IN (...)` filter.
   */
  readyOfExercises(db: TenantTx, exerciseIds: readonly string[]): Promise<ExerciseMedia[]> {
    if (exerciseIds.length === 0) return Promise.resolve([]);
    return db.exerciseMedia.findMany({
      where: { exerciseId: { in: [...exerciseIds] }, deletedAt: null, status: 'READY' },
      orderBy: [{ exerciseId: 'asc' }, { position: 'asc' }, { id: 'asc' }],
    });
  }
}
