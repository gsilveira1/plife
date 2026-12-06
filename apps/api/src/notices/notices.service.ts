import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type {
  NoticeCountDto,
  NoticeListDto,
  NoticeListQuery,
  NoticeType,
} from '@personallife/contracts';
import { tenantOf } from '../authz/principal';
import type { UserPrincipal } from '../authz/principal';
import { Clock } from '../common/clock';
import { NotFoundError } from '../common/errors/domain-error';
import { keysetPage } from '../common/pagination/keyset-cursor';
import { PrismaService } from '../tenancy/prisma.service';
import type { TenantTx } from '../tenancy/prisma.service';
import { getLogger } from '../telemetry/logger';
import type { NoticeSubject } from './notice-grouping';
import { NoticeMailSender } from './notice-mail.queue';
import { NOTICE_RECIPIENTS } from './notice-recipients';
import type { NoticeRecipientsFn } from './notice-recipients';
import { clientDisplayName, toNoticeDto } from './notices.mapper';
import { NOTICE_CURSOR, NoticesRepository } from './notices.repository';

/** The result of `raise` for one recipient. Step 6 sends the urgent e-mail only when `created` is true. */
export interface RaisedNotice {
  tenantId: string;
  type: NoticeType;
  noticeId: string;
  userId: string;
  created: boolean;
}

/**
 * The in-app notices (notices plan, step 2).
 * - `raise` and `resolve` are for the other modules. They run in the transaction of the caller, so the
 *   notice and the domain change commit together. They never open a transaction, and they make no call
 *   outside the database of the transaction.
 * - `afterCommit` is the second step of `raise` (AV-A2). The caller calls it with the result of `raise`
 *   after its transaction commits. It queues the urgent e-mail of the new notices.
 * - The other methods are for the routes. They read and change only the notices of the caller.
 */
@Injectable()
export class NoticesService {
  private readonly logger = getLogger('notices');

  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: NoticesRepository,
    private readonly clock: Clock,
    @Inject(NOTICE_RECIPIENTS) private readonly recipientsOf: NoticeRecipientsFn,
    private readonly mail: NoticeMailSender,
  ) {}

  /**
   * Upserts the open notice of `type` and `subject.subjectKey` for each recipient (the tenant owners).
   * An open notice gets one more occurrence and becomes unread again. Otherwise a new notice starts.
   * `tx` must be a transaction of `PrismaService.forTenant(tenantId)`. After the commit, give the result to
   * `afterCommit`.
   */
  async raise(
    tx: TenantTx,
    tenantId: string,
    type: NoticeType,
    subject: NoticeSubject,
  ): Promise<RaisedNotice[]> {
    if (subject.subjectKey.length === 0) throw new Error('A notice needs a subject key');
    const recipients = await this.recipientsOf(tx, tenantId);
    if (recipients.length === 0) {
      this.logger.warn({ tenantId, type }, 'notice not raised: the tenant has no recipient');
      return [];
    }
    const now = this.clock.now();
    const raised: RaisedNotice[] = [];
    for (const userId of recipients) {
      const row = await this.repository.upsertOpen(tx, {
        id: randomUUID(),
        tenantId,
        userId,
        type,
        subject,
        now,
      });
      raised.push({ tenantId, type, noticeId: row.noticeId, userId, created: row.created });
    }
    this.logger.debug(
      { tenantId, type, noticeIds: raised.map((r) => r.noticeId) },
      'notice raised',
    );
    return raised;
  }

  /**
   * Call it after the transaction of `raise` commits, with the result of `raise` (AV-A2). A new notice of an
   * e-mail type queues its urgent e-mail (step 6). The queue uses its own connection, so this call must not
   * run while the transaction is open: a slow queue then makes the transaction time out. A failed enqueue
   * writes an error log and a metric, and does not throw. A crash between the commit and this call loses
   * that e-mail (accepted risk, as a crash before the SMTP send).
   */
  async afterCommit(raised: readonly RaisedNotice[]): Promise<void> {
    await this.mail.afterRaise(raised);
  }

  /** Sets `resolvedAt` on the open notices of `type` and `subjectKey` (all recipients). Returns the count. */
  async resolve(
    tx: TenantTx,
    tenantId: string,
    type: NoticeType,
    subjectKey: string,
  ): Promise<number> {
    return this.repository.resolveOpen(tx, { tenantId, type, subjectKey, now: this.clock.now() });
  }

  /**
   * Sets `resolvedAt` on the open notices of all the `types` and `subjectKeys`, with one statement.
   * Returns the count. When a list is empty, it sends no statement and returns 0.
   */
  async resolveMany(
    tx: TenantTx,
    tenantId: string,
    types: readonly NoticeType[],
    subjectKeys: readonly string[],
  ): Promise<number> {
    if (types.length === 0 || subjectKeys.length === 0) return 0;
    return this.repository.resolveManyOpen(tx, {
      tenantId,
      types,
      subjectKeys,
      now: this.clock.now(),
    });
  }

  /**
   * Sets `resolvedAt` on the open notices of all types of one client, with one statement (AV-A1). The client
   * delete calls it in its transaction: the pages of a deleted client answer 404, so these notices can
   * never become resolved in a different way. Returns the count.
   */
  async resolveForClient(tx: TenantTx, tenantId: string, clientId: string): Promise<number> {
    return this.repository.resolveOpenForClient(tx, { tenantId, clientId, now: this.clock.now() });
  }

  async count(user: UserPrincipal): Promise<NoticeCountDto> {
    const db = this.prisma.forTenant(tenantOf(user));
    return { unread: await this.repository.countUnread(db, user.userId) };
  }

  /** Ordered by `updatedAt DESC, id DESC`. The client names of the page come from one query. */
  async list(user: UserPrincipal, query: NoticeListQuery): Promise<NoticeListDto> {
    const db = this.prisma.forTenant(tenantOf(user));
    const after = query.cursor ? NOTICE_CURSOR.decode(query.cursor) : undefined;
    const { rows, clients } = await db.$transaction(async (tx) => {
      const found = await this.repository.list(tx, {
        userId: user.userId,
        tab: query.tab,
        after,
        limit: query.limit,
      });
      const clientIds = [
        ...new Set(
          found.slice(0, query.limit).flatMap((row) => (row.clientId ? [row.clientId] : [])),
        ),
      ];
      return { rows: found, clients: await this.repository.clientsByIds(tx, clientIds) };
    });
    const page = keysetPage(rows, query.limit, (last) =>
      NOTICE_CURSOR.encode({ updatedAt: last.updatedAt, id: last.id }),
    );
    return {
      items: page.items.map((row) =>
        toNoticeDto(row, row.clientId ? clientDisplayName(clients.get(row.clientId)) : null),
      ),
      nextCursor: page.nextCursor,
    };
  }

  /** 404 when the caller has no notice with the id: the notice of another user is not revealed. */
  async markRead(user: UserPrincipal, id: string): Promise<void> {
    const tenantId = tenantOf(user);
    const db = this.prisma.forTenant(tenantId);
    const found = await this.repository.markRead(db, {
      tenantId,
      userId: user.userId,
      id,
      now: this.clock.now(),
    });
    if (!found) throw new NotFoundError('Notice not found');
  }

  async markAllRead(user: UserPrincipal): Promise<void> {
    const tenantId = tenantOf(user);
    const db = this.prisma.forTenant(tenantId);
    await this.repository.markAllRead(db, { tenantId, userId: user.userId, now: this.clock.now() });
  }
}
