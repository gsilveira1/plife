import { describe, expect, it } from 'vitest';
import { ValidationError } from '../common/errors/domain-error';
import { decodeCursor, encodeCursor, toPage } from './cursor';

describe('admin cursor', () => {
  it('round-trips an id and refuses a value that is not an id with a 400', () => {
    const id = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f60';
    expect(decodeCursor(encodeCursor(id))).toBe(id);
    expect(() => decodeCursor(Buffer.from("' OR 1=1").toString('base64url'))).toThrow(
      ValidationError,
    );
    expect(decodeCursor(undefined)).toBeUndefined();
  });

  it('cuts the rows to the limit and points the cursor at the last item of the page', () => {
    const rows = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    expect(toPage(rows, 2)).toEqual({
      items: [{ id: 'a' }, { id: 'b' }],
      nextCursor: encodeCursor('b'),
    });
    expect(toPage(rows, 3).nextCursor).toBeNull();
    expect(toPage([], 3)).toEqual({ items: [], nextCursor: null });
  });
});
