import { describe, expect, it } from 'vitest';
import type { RequestWithPrincipal } from '../../authz/principal';
import { idempotencyScope, requestHash } from './idempotency.interceptor';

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
});
