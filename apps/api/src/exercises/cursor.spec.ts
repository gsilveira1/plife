import { describe, expect, it } from 'vitest';
import { ValidationError } from '../common/errors/domain-error';
import { decodeCursor, encodeCursor } from './cursor';

describe('cursor', () => {
  it('round-trips the sort keys', () => {
    const cursor = encodeCursor({ n: 'Supino reto', i: 'abc' });
    expect(cursor).not.toContain('=');
    expect(decodeCursor(cursor, ['n', 'i'])).toEqual({ n: 'Supino reto', i: 'abc' });
  });

  it('rejects a malformed cursor with a 400', () => {
    expect(() => decodeCursor('not-base64-json', ['n'])).toThrow(ValidationError);
    expect(() => decodeCursor(Buffer.from('[1]').toString('base64url'), ['n'])).toThrow(
      ValidationError,
    );
    expect(() => decodeCursor(encodeCursor({ n: 'x' }), ['n', 'i'])).toThrow(ValidationError);
  });
});
