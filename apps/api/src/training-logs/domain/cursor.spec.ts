import { describe, expect, it } from 'vitest';
import { DomainError } from '../../common/errors/domain-error';
import { decodeSessionCursor, encodeSessionCursor } from './cursor';

describe('session cursor', () => {
  it('round-trips the start time and the id', () => {
    const cursor = {
      startedAt: new Date('2026-10-17T10:00:00.123Z'),
      id: '11111111-1111-4111-8111-111111111111',
    };
    const decoded = decodeSessionCursor(encodeSessionCursor(cursor));
    expect(decoded.id).toBe(cursor.id);
    expect(decoded.startedAt.toISOString()).toBe(cursor.startedAt.toISOString());
  });

  it('rejects a malformed cursor with VALIDATION_FAILED', () => {
    for (const raw of ['', 'abc', Buffer.from('not-a-date|not-an-id').toString('base64url')]) {
      try {
        decodeSessionCursor(raw);
        expect.unreachable('cursor should be rejected');
      } catch (error) {
        expect(error).toBeInstanceOf(DomainError);
        expect((error as DomainError).code).toBe('VALIDATION_FAILED');
      }
    }
  });
});
