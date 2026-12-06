import type { NoticeType } from '@personallife/contracts';
import { isUuid } from '../common/uuid';
import { NOTICES_MAIL_JOB, jobIdOf } from '../jobs/job-definitions';

/**
 * Notices plan, step 6: the single rule "which notice types send an e-mail" (section 4: `OWN_NUMBER_DOWN`
 * and `QUOTA_100`). `MEDICAL_CLEARANCE` is urgent, but it sends no e-mail.
 */
export const EMAIL_NOTICE_TYPES = [
  'OWN_NUMBER_DOWN',
  'QUOTA_100',
] as const satisfies readonly NoticeType[];
export type EmailNoticeType = (typeof EMAIL_NOTICE_TYPES)[number];

export function sendsNoticeEmail(type: NoticeType): type is EmailNoticeType {
  return (EMAIL_NOTICE_TYPES as readonly NoticeType[]).includes(type);
}

/** The delay between a new notice and its e-mail. The trainer can read the notice in the app first. */
export const NOTICE_MAIL_DELAY_SECONDS = 5 * 60;

/** At most one notice e-mail of each user and type in this period. */
export const NOTICE_MAIL_WINDOW_MS = 24 * 3600 * 1000;

/** The payload of `notices.mail`: ids and the type only, no personal data (RC05). */
export interface NoticeMailJobData {
  tenantId: string;
  noticeId: string;
  userId: string;
  type: EmailNoticeType;
}

/**
 * The job id and the singleton key of the e-mail of one notice. A notice row is new only one time, so a
 * second send for the same notice inserts nothing (atomic claim of the enqueue, CLAUDE.md 1.D).
 */
export function noticeMailJobKeys(noticeId: string): { id: string; singletonKey: string } {
  const singletonKey = `${NOTICES_MAIL_JOB}:${noticeId}`;
  return { id: jobIdOf(singletonKey), singletonKey };
}

/** Parses the payload of `notices.mail`. Returns `null` when the payload is not valid. */
export function parseNoticeMailData(data: unknown): NoticeMailJobData | null {
  if (data === null || typeof data !== 'object') return null;
  const record = data as Record<string, unknown>;
  const { tenantId, noticeId, userId, type } = record;
  if (!isUuid(tenantId) || !isUuid(noticeId) || !isUuid(userId)) return null;
  if (typeof type !== 'string' || !sendsNoticeEmail(type as NoticeType)) return null;
  return { tenantId, noticeId, userId, type: type as EmailNoticeType };
}
