/**
 * Texts of the notice bell (notices plan, step 5). A notice row has no text (RC05): the PWA writes the
 * text from the type, the client name that the API reads, and the number of grouped events.
 */
import type { NoticeDto, NoticeType } from '@personallife/contracts';
import { t } from '../../i18n/index.ts';

/** The text on the badge of the bell: none at 0, the number from 1 to 9, and "9+" above 9. */
export function formatBadgeCount(count: number): string | null {
  if (count <= 0) return null;
  return count > 9 ? '9+' : String(count);
}

/** The accessible name of the bell. It has the real count, also above 9. */
export function bellLabel(count: number | undefined): string {
  if (!count) return t('notices.bellLabel');
  if (count === 1) return t('notices.bellLabelOne');
  return t('notices.bellLabelMany', { count });
}

const monthName = new Intl.DateTimeFormat('pt-BR', { month: 'long', timeZone: 'UTC' });

/** The month of a quota notice. The group key ends with `YYYY-MM` (for example `band:80:2026-12`). */
function quotaMonth(subjectKey: string): string {
  const match = /(\d{4})-(\d{2})$/.exec(subjectKey);
  if (!match) return t('notices.text.currentMonth');
  return monthName.format(new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1)));
}

type TextOf = (notice: NoticeDto, name: string) => string;

const TEXT: Record<NoticeType, TextOf> = {
  ANAMNESIS_SUBMITTED: (_, name) => t('notices.text.ANAMNESIS_SUBMITTED', { name }),
  MEDICAL_CLEARANCE: (_, name) => t('notices.text.MEDICAL_CLEARANCE', { name }),
  ANAMNESIS_EXPIRED: (_, name) => t('notices.text.ANAMNESIS_EXPIRED', { name }),
  MESSAGE_FAILED: (n) =>
    n.occurrences > 1
      ? t('notices.text.MESSAGE_FAILED_MANY', { count: n.occurrences })
      : t('notices.text.MESSAGE_FAILED_ONE'),
  CLIENT_REPLIED: (n, name) =>
    n.occurrences > 1
      ? t('notices.text.CLIENT_REPLIED_MANY', { name, count: n.occurrences })
      : t('notices.text.CLIENT_REPLIED_ONE', { name }),
  CLIENT_OPTED_OUT: (_, name) => t('notices.text.CLIENT_OPTED_OUT', { name }),
  OWN_NUMBER_DOWN: () => t('notices.text.OWN_NUMBER_DOWN'),
  QUOTA_80: (n) => t('notices.text.QUOTA_80', { month: quotaMonth(n.subjectKey) }),
  QUOTA_100: (n) => t('notices.text.QUOTA_100', { month: quotaMonth(n.subjectKey) }),
};

/** The pt-BR text of a notice. A removed client (`clientName` null) shows as "Aluno removido". */
export function noticeText(notice: NoticeDto): string {
  const name = notice.clientName ?? t('notices.removedClient');
  return TEXT[notice.type](notice, name);
}

/** The icon of each type (the icons of the prototype). The icon is decoration only. */
export const NOTICE_ICON: Record<NoticeType, string> = {
  ANAMNESIS_SUBMITTED: '📋',
  MEDICAL_CLEARANCE: '⚕️',
  ANAMNESIS_EXPIRED: '⌛',
  MESSAGE_FAILED: '⚠️',
  CLIENT_REPLIED: '💬',
  CLIENT_OPTED_OUT: '🔕',
  OWN_NUMBER_DOWN: '📵',
  QUOTA_80: '📊',
  QUOTA_100: '⛔',
};

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** The time since `iso` in pt-BR ("agora", "há 12 min", "há 5 h", "há 3 d"). */
export function relativeTime(iso: string, now: Date = new Date()): string {
  const elapsed = now.getTime() - new Date(iso).getTime();
  if (Number.isNaN(elapsed) || elapsed < MINUTE) return t('notices.time.now');
  if (elapsed < HOUR) return t('notices.time.minutes', { count: Math.floor(elapsed / MINUTE) });
  if (elapsed < DAY) return t('notices.time.hours', { count: Math.floor(elapsed / HOUR) });
  return t('notices.time.days', { count: Math.floor(elapsed / DAY) });
}

/** A notice is unread when it is not read and not resolved (the same rule as the API count). */
export function isUnread(notice: NoticeDto): boolean {
  return notice.readAt === null && notice.resolvedAt === null;
}
