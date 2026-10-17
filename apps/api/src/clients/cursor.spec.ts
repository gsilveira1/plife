import { describe, expect, it } from 'vitest';
import { decodeClientCursor, encodeClientCursor } from './cursor';

describe('client cursor', () => {
  it('round-trips name and id', () => {
    const cursor = { name: 'Ana Ção', id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f60' };
    expect(decodeClientCursor(encodeClientCursor(cursor))).toEqual(cursor);
  });

  it('rejects an unreadable cursor with a validation error', () => {
    expect(() => decodeClientCursor('not-base64-json')).toThrowError(/Invalid cursor/);
    expect(() => decodeClientCursor(Buffer.from('{"x":1}').toString('base64url'))).toThrowError(
      /Invalid cursor/,
    );
  });
});
