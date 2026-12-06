import { z } from 'zod';
import { CursorQuery, isoDateTime, page, uuid } from './common.js';
import { NoticeType } from './enums.js';

/**
 * Notices plan (`docs/avisos-implementation-plan.md`): the in-app notices of one user of a tenant.
 * A notice has no text, phone, e-mail, or token (RC05). The PWA writes the text from the type.
 */

/** The urgent types (section 4 of the notices plan). The bell shows the "urgente" badge on them; the list sorts on `updatedAt` only. */
export const URGENT_NOTICE_TYPES = [
  'MEDICAL_CLEARANCE',
  'OWN_NUMBER_DOWN',
  'QUOTA_100',
] as const satisfies readonly NoticeType[];

export function isUrgentNoticeType(type: NoticeType): boolean {
  return (URGENT_NOTICE_TYPES as readonly NoticeType[]).includes(type);
}

export const NoticeDto = z.object({
  id: uuid,
  type: NoticeType,
  /** The group key, for example `anamnesis:<id>` or `band:80:2026-12`. */
  subjectKey: z.string(),
  clientId: uuid.nullable(),
  anamnesisId: uuid.nullable(),
  senderId: uuid.nullable(),
  /** The API reads the client name when it reads the list. The notice row does not keep it (RC05). */
  clientName: z.string().nullable(),
  /** The number of events in the notice. */
  occurrences: z.number().int().min(1),
  readAt: isoDateTime.nullable(),
  resolvedAt: isoDateTime.nullable(),
  createdAt: isoDateTime,
  updatedAt: isoDateTime,
  /** True when the type is in `URGENT_NOTICE_TYPES`. */
  urgent: z.boolean(),
});
export type NoticeDto = z.infer<typeof NoticeDto>;

/** `unread` = the notices that are not read and not resolved. `all` = all the notices of the user. */
export const NoticeListTab = z.enum(['unread', 'all']);
export type NoticeListTab = z.infer<typeof NoticeListTab>;

/** The query of the notice list (step 2 of the notices plan). */
export const NoticeListQuery = CursorQuery.extend({
  tab: NoticeListTab.default('unread'),
});
export type NoticeListQuery = z.infer<typeof NoticeListQuery>;

export const NoticeListDto = page(NoticeDto);
export type NoticeListDto = z.infer<typeof NoticeListDto>;

/** The number of notices that are not read and not resolved. */
export const NoticeCountDto = z.object({
  unread: z.number().int().min(0),
});
export type NoticeCountDto = z.infer<typeof NoticeCountDto>;
