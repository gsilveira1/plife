import os from 'node:os';
import path from 'node:path';
import { REPDB_COMMIT } from '@personallife/contracts';
import { describe, expect, it } from 'vitest';
import { parseRepdbMediaEnv } from './repdb-media-env';

describe('parseRepdbMediaEnv', () => {
  it('uses the defaults, and an empty value counts as not set', () => {
    const env = parseRepdbMediaEnv({ REPDB_SOURCE_DIR: '', REPDB_IMPORT_CONCURRENCY: '' });
    expect(env.REPDB_SOURCE_DIR).toBeUndefined();
    // R-S7: the user cache directory, not the shared temporary directory.
    expect(env.REPDB_CACHE_DIR).toBe(
      path.join(os.homedir(), '.cache', 'personallife', 'repdb', REPDB_COMMIT),
    );
    expect(env.REPDB_CACHE_DIR.startsWith(os.tmpdir())).toBe(false);
    expect(env.REPDB_IMPORT_CONCURRENCY).toBe(4);
    expect(env.REPDB_MEDIA_ENQUEUE).toBe(true);
  });

  it('R-S7: uses XDG_CACHE_HOME when it is an absolute path', () => {
    expect(parseRepdbMediaEnv({ XDG_CACHE_HOME: '/srv/cache' }).REPDB_CACHE_DIR).toBe(
      path.join('/srv/cache', 'personallife', 'repdb', REPDB_COMMIT),
    );
    expect(parseRepdbMediaEnv({ XDG_CACHE_HOME: 'relative' }).REPDB_CACHE_DIR).toBe(
      path.join(os.homedir(), '.cache', 'personallife', 'repdb', REPDB_COMMIT),
    );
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
