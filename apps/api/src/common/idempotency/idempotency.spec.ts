import { describe, expect, it } from 'vitest';
import type { RequestWithPrincipal } from '../../authz/principal';
import {
  IDEMPOTENCY_TTL_MS,
  idempotencyExpiry,
  idempotencyScope,
  replayBody,
  requestHash,
} from './idempotency.interceptor';

describe('idempotency', () => {
  it('hashes method, path, and body; a different body gives a different hash', () => {
    const a = requestHash('POST', '/v1/link/sessions', { id: '1' });
    const b = requestHash('POST', '/v1/link/sessions', { id: '2' });
    const c = requestHash('post', '/v1/link/sessions', { id: '1' });
    expect(a).not.toBe(b);
    expect(a).toBe(c);
    expect(a).toHaveLength(64);
  });

  it('scopes the key by the actor', () => {
    const user = { principal: { kind: 'user', userId: 'u1' } } as unknown as RequestWithPrincipal;
    const link = { principal: { kind: 'link', linkId: 'l1' } } as unknown as RequestWithPrincipal;
    expect(idempotencyScope(user)).toBe('user:u1');
    expect(idempotencyScope(link)).toBe('link:l1');
    expect(idempotencyScope({} as RequestWithPrincipal)).toBeNull();
  });

  describe('replayBody (S3/A7)', () => {
    it('keeps only the top-level id fields with a string value', () => {
      expect(
        replayBody({
          id: 's1',
          clientId: 'c1',
          workoutName: 'Treino A',
          name: 'Maria',
          phone: '+5551999998888',
          activeLinkId: null,
          url: 'https://app/l/secret-token',
          sets: [{ id: 'x1', reps: 10 }],
          nested: { id: 'n1' },
        }),
      ).toEqual({ id: 's1', clientId: 'c1' });
    });

    it('maps an array to the id fields of each element and other values to null', () => {
      expect(replayBody([{ id: 'a', name: 'Maria' }, 'text', { notes: 'x' }])).toEqual([
        { id: 'a' },
        null,
        {},
      ]);
      expect(replayBody(undefined)).toBeNull();
      expect(replayBody(null)).toBeNull();
      expect(replayBody('Maria')).toBeNull();
      expect(replayBody(42)).toBeNull();
    });
  });

  it('expires a stored response 24 hours after the request', () => {
    const now = new Date('2026-10-17T10:00:00.000Z');
    expect(IDEMPOTENCY_TTL_MS).toBe(24 * 3600 * 1000);
    expect(idempotencyExpiry(now).toISOString()).toBe('2026-10-18T10:00:00.000Z');
  });
});
