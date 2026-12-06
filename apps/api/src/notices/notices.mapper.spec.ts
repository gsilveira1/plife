import { NoticeDto } from '@personallife/contracts';
import { describe, expect, it } from 'vitest';
import { clientDisplayName, toNoticeDto } from './notices.mapper';
import { NOW, noticeRow } from './__tests__/fixtures';

const LATER = new Date('2026-12-06T13:00:00.000Z');

describe('notices mapper', () => {
  it('maps a row to the contract with the client name of the read time', () => {
    const dto = toNoticeDto(noticeRow({ occurrences: 3, readAt: LATER }), 'Ana');
    expect(NoticeDto.parse(dto)).toEqual(dto);
    expect(dto).toMatchObject({
      clientName: 'Ana',
      occurrences: 3,
      readAt: LATER.toISOString(),
      resolvedAt: null,
      createdAt: NOW.toISOString(),
      urgent: false,
    });
    expect(dto).not.toHaveProperty('tenantId');
    expect(dto).not.toHaveProperty('userId');
  });

  it('marks the urgent types', () => {
    expect(toNoticeDto(noticeRow({ type: 'MEDICAL_CLEARANCE' }), null).urgent).toBe(true);
    expect(toNoticeDto(noticeRow({ type: 'QUOTA_100', clientId: null }), null).urgent).toBe(true);
    expect(toNoticeDto(noticeRow({ type: 'QUOTA_80', clientId: null }), null).urgent).toBe(false);
  });

  it('gives the client name only for a client that is not deleted and not anonymized', () => {
    const base = { name: 'Ana', deletedAt: null, anonymizedAt: null };
    expect(clientDisplayName(base)).toBe('Ana');
    expect(clientDisplayName({ ...base, deletedAt: NOW })).toBeNull();
    expect(clientDisplayName({ ...base, deletedAt: NOW, anonymizedAt: NOW })).toBeNull();
    expect(clientDisplayName(undefined)).toBeNull();
  });
});
