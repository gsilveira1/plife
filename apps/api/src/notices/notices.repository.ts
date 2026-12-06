import { Injectable } from '@nestjs/common';
import type { NoticeListTab } from '@personallife/contracts';
import { cursorField, pipeCursor } from '../common/pagination/keyset-cursor';
import type { CursorField, CursorValue } from '../common/pagination/keyset-cursor';
import type { Notice, Prisma } from '../generated/prisma/client';
import type { TenantTx } from '../tenancy/prisma.service';
import {
  openNoticeUpsertSql,
  resolveManyOpenNoticesSql,
  resolveOpenNoticesSql,
} from './notice-grouping';
import type {
  OpenNoticeInput,
  ResolveManyNoticesInput,
  ResolveNoticesInput,
} from './notice-grouping';
import type { NoticeClient } from './notices.mapper';

/** The keyset of the list: `updatedAt DESC, id DESC`, as `<ISO instant>|<id>`. */
export const NOTICE_CURSOR = pipeCursor({ updatedAt: cursorField.instant, id: cursorField.uuid });
export type NoticeCursor = CursorValue<{
  updatedAt: CursorField<Date>;
  id: CursorField<string>;
}>;

export interface ListNoticesFilter {
  userId: string;
  tab: NoticeListTab;
  after?: NoticeCursor | undefined;
  limit: number;
}

export interface UserNoticeTarget {
  tenantId: string;
  userId: string;
  now: Date;
}

/**
 * Data access of the notices. Every method takes the tenant-scoped client or transaction of the caller, so
 * RLS applies. The raw statements also filter on `tenantId`. A read or a resolve does not change
 * `updatedAt`: it is the time of the last event, and the list sorts on it.
 */
@Injectable()
export class NoticesRepository {
  async upsertOpen(
    tx: TenantTx,
    input: OpenNoticeInput,
  ): Promise<{ noticeId: string; created: boolean }> {
    const rows = await tx.$queryRaw<{ noticeId: string; created: boolean }[]>(
      openNoticeUpsertSql(input),
    );
    const row = rows[0];
    if (!row) throw new Error('The notice upsert returned no row');
    return row;
  }

  resolveOpen(tx: TenantTx, input: ResolveNoticesInput): Promise<number> {
    return tx.$executeRaw(resolveOpenNoticesSql(input));
  }

  resolveManyOpen(tx: TenantTx, input: ResolveManyNoticesInput): Promise<number> {
    return tx.$executeRaw(resolveManyOpenNoticesSql(input));
  }

  /** Sets `resolvedAt` on the open notices of all types that have the client id. */
  resolveOpenForClient(
    tx: TenantTx,
    input: { tenantId: string; clientId: string; now: Date },
  ): Promise<number> {
    return tx.$executeRaw`
      UPDATE "notices" SET "resolvedAt" = ${input.now}
      WHERE "tenantId" = ${input.tenantId}::uuid AND "clientId" = ${input.clientId}::uuid
        AND "resolvedAt" IS NULL`;
  }

  /** Page ordered by `updatedAt DESC, id DESC`. Returns `limit + 1` rows to show if a next page exists. */
  list(db: TenantTx, filter: ListNoticesFilter): Promise<Notice[]> {
    const where: Prisma.NoticeWhereInput = { userId: filter.userId };
    if (filter.tab === 'unread') {
      where.readAt = null;
      where.resolvedAt = null;
    }
    if (filter.after) {
      where.OR = [
        { updatedAt: { lt: filter.after.updatedAt } },
        { updatedAt: filter.after.updatedAt, id: { lt: filter.after.id } },
      ];
    }
    return db.notice.findMany({
      where,
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: filter.limit + 1,
    });
  }

  /** The notices of the user that are not read and not resolved (index on `userId, readAt, resolvedAt`). */
  countUnread(db: TenantTx, userId: string): Promise<number> {
    return db.notice.count({ where: { userId, readAt: null, resolvedAt: null } });
  }

  /** False when no notice of the user has the id. A notice that is already read keeps its first `readAt`. */
  async markRead(db: TenantTx, target: UserNoticeTarget & { id: string }): Promise<boolean> {
    const rows = await db.$queryRaw<{ id: string }[]>`
      UPDATE "notices" SET "readAt" = COALESCE("readAt", ${target.now})
      WHERE "id" = ${target.id}::uuid AND "tenantId" = ${target.tenantId}::uuid
        AND "userId" = ${target.userId}::uuid
      RETURNING "id"`;
    return rows.length === 1;
  }

  markAllRead(db: TenantTx, target: UserNoticeTarget): Promise<number> {
    return db.$executeRaw`
      UPDATE "notices" SET "readAt" = ${target.now}
      WHERE "tenantId" = ${target.tenantId}::uuid AND "userId" = ${target.userId}::uuid
        AND "readAt" IS NULL`;
  }

  /** The clients of a page in ONE query (no N+1). A missing client is not in the map. */
  async clientsByIds(db: TenantTx, clientIds: string[]): Promise<Map<string, NoticeClient>> {
    if (clientIds.length === 0) return new Map();
    const rows = await db.client.findMany({
      where: { id: { in: clientIds } },
      select: { id: true, name: true, deletedAt: true, anonymizedAt: true },
    });
    return new Map(rows.map(({ id, ...client }) => [id, client]));
  }
}
