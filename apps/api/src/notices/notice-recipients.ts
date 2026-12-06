import type { TenantTx } from '../tenancy/prisma.service';

/** The system role of the recipients of all the notice types (section 4 of the notices plan). */
export const NOTICE_RECIPIENT_ROLE = 'TENANT_OWNER';

/** The Nest token of the recipient rule. Tests replace the rule through this token. */
export const NOTICE_RECIPIENTS = Symbol('NOTICE_RECIPIENTS');

export type NoticeRecipientsFn = (tx: TenantTx, tenantId: string) => Promise<string[]>;

/**
 * The single recipient rule of the notices: the user ids of the tenant owners. A future "responsible
 * trainer" rule changes only this function. It reads in the transaction of the caller, so the recipients
 * and the notice rows come from the same snapshot.
 */
export const noticeRecipients: NoticeRecipientsFn = async (tx, tenantId) => {
  const rows = await tx.membership.findMany({
    where: { tenantId, role: { key: NOTICE_RECIPIENT_ROLE, system: true } },
    select: { userId: true },
    distinct: ['userId'],
    orderBy: { userId: 'asc' },
  });
  return [...new Set(rows.map((row) => row.userId))];
};
