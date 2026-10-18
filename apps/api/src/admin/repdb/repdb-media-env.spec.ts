import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { parseRepdbMediaEnv } from './repdb-media-env';

describe('parseRepdbMediaEnv', () => {
  it('uses the defaults, and an empty value counts as not set', () => {
    const env = parseRepdbMediaEnv({ REPDB_SOURCE_DIR: '', REPDB_IMPORT_CONCURRENCY: '' });
    expect(env.REPDB_SOURCE_DIR).toBeUndefined();
    expect(env.REPDB_CACHE_DIR.startsWith(os.tmpdir())).toBe(true);
    expect(env.REPDB_IMPORT_CONCURRENCY).toBe(4);
    expect(env.REPDB_MEDIA_ENQUEUE).toBe(true);
  });

  it('reads the values', () => {
    expect(
      parseRepdbMediaEnv({
        REPDB_SOURCE_DIR: '/data/repdb',
        REPDB_CACHE_DIR: '/tmp/c',
        REPDB_IMPORT_CONCURRENCY: '8',
        REPDB_MEDIA_ENQUEUE: 'false',
      }),
    ).toEqual({
      REPDB_SOURCE_DIR: '/data/repdb',
      REPDB_CACHE_DIR: '/tmp/c',
      REPDB_IMPORT_CONCURRENCY: 8,
      REPDB_MEDIA_ENQUEUE: false,
    });
  });

  it.each([
    ['REPDB_IMPORT_CONCURRENCY', '0'],
    ['REPDB_IMPORT_CONCURRENCY', '100'],
    ['REPDB_MEDIA_ENQUEUE', 'yes'],
  ])('refuses %s=%s', (name, value) => {
    expect(() => parseRepdbMediaEnv({ [name]: value })).toThrow(new RegExp(name));
  });
});
