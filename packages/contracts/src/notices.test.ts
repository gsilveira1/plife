import { describe, expect, it } from 'vitest';
import { NoticeType } from './enums.js';
import {
  isUrgentNoticeType,
  NoticeCountDto,
  NoticeDto,
  NoticeListDto,
  NoticeListQuery,
  URGENT_NOTICE_TYPES,
} from './notices.js';

const SAMPLE_UUID = '01928f3e-8a3b-7c4d-9e5f-0123456789ab';
const NOW = '2026-12-06T12:00:00.000Z';

const notice = {
  id: SAMPLE_UUID,
  type: 'MEDICAL_CLEARANCE',
  subjectKey: `anamnesis:${SAMPLE_UUID}`,
  clientId: SAMPLE_UUID,
  anamnesisId: SAMPLE_UUID,
  senderId: null,
  clientName: 'Ana',
  occurrences: 1,
  readAt: null,
  resolvedAt: null,
  createdAt: NOW,
  updatedAt: NOW,
  urgent: true,
};

describe('NoticeType', () => {
  it('has the 9 types of the notice catalogue (section 4 of the notices plan)', () => {
    expect(NoticeType.options).toEqual([
      'ANAMNESIS_SUBMITTED',
      'MEDICAL_CLEARANCE',
      'ANAMNESIS_EXPIRED',
      'MESSAGE_FAILED',
      'CLIENT_REPLIED',
      'CLIENT_OPTED_OUT',
      'OWN_NUMBER_DOWN',
      'QUOTA_80',
      'QUOTA_100',
    ]);
  });

  it('refuses an unknown type', () => {
    expect(NoticeType.safeParse('QUOTA_50').success).toBe(false);
  });
});

describe('URGENT_NOTICE_TYPES', () => {
  it('has only MEDICAL_CLEARANCE, OWN_NUMBER_DOWN, and QUOTA_100', () => {
    expect([...URGENT_NOTICE_TYPES]).toEqual(['MEDICAL_CLEARANCE', 'OWN_NUMBER_DOWN', 'QUOTA_100']);
  });

  it('contains only valid notice types', () => {
    for (const type of URGENT_NOTICE_TYPES) expect(NoticeType.safeParse(type).success).toBe(true);
  });

  it('isUrgentNoticeType agrees with the list for every type', () => {
    for (const type of NoticeType.options)
      expect(isUrgentNoticeType(type)).toBe(
        (URGENT_NOTICE_TYPES as readonly string[]).includes(type),
      );
  });
});

describe('NoticeDto', () => {
  it('accepts a complete notice', () => {
    expect(NoticeDto.parse(notice)).toEqual(notice);
  });

  it('accepts a notice with no client, anamnesis, or sender (for example QUOTA_80)', () => {
    const quota = {
      ...notice,
      type: 'QUOTA_80',
      subjectKey: 'quota:80:2026-12',
      clientId: null,
      anamnesisId: null,
      clientName: null,
      urgent: false,
    };
    expect(NoticeDto.parse(quota)).toEqual(quota);
  });

  it('refuses occurrences below 1', () => {
    expect(NoticeDto.safeParse({ ...notice, occurrences: 0 }).success).toBe(false);
  });

  it('refuses a missing urgent flag', () => {
    const { urgent: _urgent, ...rest } = notice;
    expect(NoticeDto.safeParse(rest).success).toBe(false);
  });

  it('has no phone, e-mail, or token field (RC05)', () => {
    const keys = Object.keys(NoticeDto.shape);
    for (const forbidden of ['phone', 'email', 'token', 'text', 'body', 'message'])
      expect(keys).not.toContain(forbidden);
  });
});

describe('NoticeListQuery', () => {
  it('defaults to the unread tab and the default page size', () => {
    expect(NoticeListQuery.parse({})).toEqual({ tab: 'unread', limit: 20 });
  });

  it('accepts the all tab, a cursor, and a limit from a query string', () => {
    expect(NoticeListQuery.parse({ tab: 'all', cursor: 'abc', limit: '50' })).toEqual({
      tab: 'all',
      cursor: 'abc',
      limit: 50,
    });
  });

  it('refuses an unknown tab and a limit above 100', () => {
    expect(NoticeListQuery.safeParse({ tab: 'read' }).success).toBe(false);
    expect(NoticeListQuery.safeParse({ limit: 101 }).success).toBe(false);
  });
});

describe('NoticeListDto', () => {
  it('is a cursor page of notices', () => {
    const value = { items: [notice], nextCursor: null };
    expect(NoticeListDto.parse(value)).toEqual(value);
    expect(
      NoticeListDto.safeParse({ items: [{ ...notice, type: 'X' }], nextCursor: null }).success,
    ).toBe(false);
  });
});

describe('NoticeCountDto', () => {
  it('has the unread count only', () => {
    expect(NoticeCountDto.parse({ unread: 3 })).toEqual({ unread: 3 });
    expect(NoticeCountDto.safeParse({ unread: -1 }).success).toBe(false);
    expect(NoticeCountDto.safeParse({ unread: 1.5 }).success).toBe(false);
  });
});
