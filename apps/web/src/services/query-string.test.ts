import { describe, expect, it } from 'vitest';
import { queryString } from './query-string.ts';

describe('queryString', () => {
  it('keeps the order of the keys and leaves out the empty values', () => {
    expect(
      queryString({ limit: 20, cursor: undefined, q: 'ana maria', status: null, modality: '' }),
    ).toBe('?limit=20&q=ana+maria');
    expect(queryString({ includeInactive: true, page: 0 })).toBe('?includeInactive=true&page=0');
  });

  it('gives an empty text when no value is sent', () => {
    expect(queryString({})).toBe('');
    expect(queryString({ q: '', cursor: undefined })).toBe('');
  });
});
