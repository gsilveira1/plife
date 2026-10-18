import { Injectable } from '@nestjs/common';
import type { MediaFailReason, StoredMediaVariants } from '@personallife/contracts';
import { PlatformPrisma } from '../../admin/platform-prisma';
import type { Prisma, PrismaClient } from '../../generated/prisma/client';
import { PrismaService } from '../../tenancy/prisma.service';
import type { ClaimProbe } from './media-claim';
import { claimWhere, claimedWhere } from './media-claim';

/** The delegate that the worker uses. A tenant client and the admin client both have it. */
export type MediaDb = Pick<PrismaClient, 'exerciseMedia'>;

export interface MediaRow extends ClaimProbe {
  id: string;
  tenantId: string | null;
  rawKey: string | null;
  source: string | null;
  createdAt: Date;
}

export interface ReadyData {
  kind: 'IMAGE' | 'VIDEO';
  variants: StoredMediaVariants;
  bytes: number;
  durationSec: number | null;
  sha256: string;
  processedAt: Date;
}

export interface MediaRef {
  mediaId: string;
  tenantId: string | null;
}

const ROW_SELECT = {
  id: true,
  tenantId: true,
  kind: true,
  status: true,
  rawKey: true,
  source: true,
  createdAt: true,
  deletedAt: true,
} as const;

/**
 * The connections of the media worker (section 5.1):
 * - a tenant item: the tenant client (`set_config('app.tenant_id')` and RLS);
 * - a platform item (`tenantId` null): the admin connection, through `PlatformPrisma`, the only door to it.
 */
@Injectable()
export class MediaDatabases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly platform: PlatformPrisma,
  ) {}

  of(tenantId: string | null): MediaDb {
    return tenantId === null ? this.platform.db : this.prisma.forTenant(tenantId);
  }

  /** The admin connection: the sweep selection and the sha256 rule read the items of all tenants. */
  get admin(): MediaDb {
    return this.platform.db;
  }
}

/**
 * The writes of one `media.process` run. Each write is one conditional UPDATE, so the result tells whether
 * the item was in the expected state (count 1) or not (count 0).
 */
@Injectable()
export class MediaRowStore {
  constructor(private readonly databases: MediaDatabases) {}

  /** The atomic claim: PENDING (or stale PROCESSING) to PROCESSING. True when this run holds the item. */
  async claim(ref: MediaRef, now: Date, staleMinutes: number): Promise<boolean> {
    const result = await this.databases.of(ref.tenantId).exerciseMedia.updateMany({
      where: claimWhere(ref.mediaId, ref.tenantId, now, staleMinutes),
      // The claim time is the start of the stale window of this run.
      data: { status: 'PROCESSING', updatedAt: now },
    });
    return result.count === 1;
  }

  find(ref: MediaRef): Promise<MediaRow | null> {
    return this.databases.of(ref.tenantId).exerciseMedia.findFirst({
      where: { id: ref.mediaId, tenantId: ref.tenantId },
      select: ROW_SELECT,
    });
  }

  /**
   * Writes the content hash before the upload of the variants (under the lock of the hash, R-A7), so the
   * purge of a deleted item with the same hash sees this item as a user of the public objects. The write
   * keeps `updatedAt` at the claim time (`lease`), so the stale window and the conditional release still
   * identify this run.
   */
  async recordSha(ref: MediaRef, sha256: string, lease: Date): Promise<boolean> {
    return this.update(ref, { sha256, updatedAt: lease });
  }

  /** READY only while the item is not deleted: the API can delete it during the processing. */
  async markReady(ref: MediaRef, data: ReadyData): Promise<boolean> {
    return this.update(
      ref,
      {
        status: 'READY',
        kind: data.kind,
        variants: data.variants as Prisma.InputJsonValue,
        bytes: data.bytes,
        durationSec: data.durationSec,
        sha256: data.sha256,
        processedAt: data.processedAt,
        failReason: null,
      },
      { deletedAt: null },
    );
  }

  async markFailed(ref: MediaRef, reason: MediaFailReason, now: Date): Promise<boolean> {
    return this.update(ref, { status: 'FAILED', failReason: reason, processedAt: now });
  }

  /**
   * Clears the raw key of a FAILED item after the delete of its raw object (R-S1). The condition on the
   * key makes the write a no-op when a different write changed the row.
   */
  async clearRawKey(ref: MediaRef, rawKey: string): Promise<boolean> {
    const result = await this.databases.of(ref.tenantId).exerciseMedia.updateMany({
      where: { id: ref.mediaId, tenantId: ref.tenantId, status: 'FAILED', rawKey },
      data: { rawKey: null },
    });
    return result.count === 1;
  }

  /**
   * Gives the item back (PROCESSING to PENDING) before a retry: after a transient error, or at the
   * worker shutdown (R-A4). The update is conditional on the claim time (`lease`), so a run never
   * releases a claim that a different run took after a stale window.
   */
  async release(ref: MediaRef, lease: Date): Promise<boolean> {
    return this.update(ref, { status: 'PENDING' }, { updatedAt: lease });
  }

  /**
   * Ends the claim of an item that the API deleted during the processing (PROCESSING to PENDING). The
   * delete changed `updatedAt`, so the condition is the delete, not the claim time: no run can claim a
   * deleted item again, so no other run holds this claim.
   */
  async releaseDeleted(ref: MediaRef): Promise<boolean> {
    return this.update(ref, { status: 'PENDING' }, { deletedAt: { not: null } });
  }

  private async update(
    ref: MediaRef,
    data: Prisma.ExerciseMediaUpdateManyMutationInput,
    extra: Prisma.ExerciseMediaWhereInput = {},
  ): Promise<boolean> {
    const result = await this.databases.of(ref.tenantId).exerciseMedia.updateMany({
      where: { ...claimedWhere(ref.mediaId, ref.tenantId), ...extra },
      data,
    });
    return result.count === 1;
  }
}
