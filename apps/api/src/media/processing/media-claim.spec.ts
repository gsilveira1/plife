import { describe, expect, it } from 'vitest';
import { claimWhere, claimedWhere, skipReasonOf, staleBefore } from './media-claim';

const MEDIA = '22222222-2222-4222-8222-222222222222';
const TENANT = '11111111-1111-4111-8111-111111111111';
const NOW = new Date('2026-10-18T12:00:00.000Z');

describe('claimWhere', () => {
  it('claims a PENDING item, or a PROCESSING item with a stale claim, of the given owner only', () => {
    expect(claimWhere(MEDIA, TENANT, NOW, 15)).toEqual({
      id: MEDIA,
      tenantId: TENANT,
      deletedAt: null,
      kind: { in: ['IMAGE', 'VIDEO'] },
      OR: [
        { status: 'PENDING' },
        { status: 'PROCESSING', updatedAt: { lt: new Date('2026-10-18T11:45:00.000Z') } },
      ],
    });
  });

  it('names tenantId null for a platform item, so a tenant payload cannot claim it', () => {
    expect(claimWhere(MEDIA, null, NOW, 15)).toMatchObject({ id: MEDIA, tenantId: null });
  });

  it('never claims a deleted item or a YOUTUBE item', () => {
    const where = claimWhere(MEDIA, TENANT, NOW, 15);
    expect(where.deletedAt).toBeNull();
    expect(where.kind).toEqual({ in: ['IMAGE', 'VIDEO'] });
  });
});

describe('claimedWhere', () => {
  it('writes only an item that is still PROCESSING', () => {
    expect(claimedWhere(MEDIA, TENANT)).toEqual({
      id: MEDIA,
      tenantId: TENANT,
      status: 'PROCESSING',
    });
  });
});

describe('staleBefore', () => {
  it('subtracts the stale time', () => {
    expect(staleBefore(NOW, 30).toISOString()).toBe('2026-10-18T11:30:00.000Z');
  });
});

describe('skipReasonOf', () => {
  const row = { status: 'PENDING' as const, kind: 'IMAGE' as const, deletedAt: null };

  it('explains each no-op of the job', () => {
    expect(skipReasonOf(null)).toBe('missing');
    expect(skipReasonOf({ ...row, deletedAt: NOW })).toBe('deleted');
    expect(skipReasonOf({ ...row, kind: 'YOUTUBE', status: 'READY' })).toBe('not-processable');
    expect(skipReasonOf({ ...row, status: 'READY' })).toBe('ready');
    expect(skipReasonOf({ ...row, status: 'FAILED' })).toBe('failed');
    expect(skipReasonOf({ ...row, status: 'PROCESSING' })).toBe('busy');
  });
});
