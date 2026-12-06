import { describe, expect, it } from 'vitest';
import { NOTICE_RETENTION_DAYS, noticeRetentionCutoff } from './notice-retention';

describe('noticeRetentionCutoff (notices plan, step 3)', () => {
  it('keeps a notice for 90 days after its last event', () => {
    expect(NOTICE_RETENTION_DAYS).toBe(90);
  });

  it('returns the instant 90 days before now', () => {
    const now = new Date('2026-12-06T10:00:00.000Z');
    expect(noticeRetentionCutoff(now).toISOString()).toBe('2026-09-07T10:00:00.000Z');
  });

  it('does not change the given date', () => {
    const now = new Date('2026-12-06T10:00:00.000Z');
    noticeRetentionCutoff(now);
    expect(now.toISOString()).toBe('2026-12-06T10:00:00.000Z');
  });
});
