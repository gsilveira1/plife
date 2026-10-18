import { describe, expect, it } from 'vitest';
import { MEDIA_CACHE_NAME } from '../exercise-media/offline/config.ts';
import { FakeCacheStorage } from '../exercise-media/offline/fakeCache.ts';
import { clearLinkCaches } from './cache.ts';

describe('clearLinkCaches', () => {
  it('deletes the sheet cache and the exercise media cache when the client leaves the link (R-W15)', async () => {
    const storage = new FakeCacheStorage();
    await storage.open('link-sheet');
    await storage.open(MEDIA_CACHE_NAME);
    await storage.open('other');
    expect(await clearLinkCaches(storage.asCacheStorage())).toBe(true);
    expect([...storage.caches.keys()]).toEqual(['other']);
  });

  it('gives false without the Cache API', async () => {
    expect(await clearLinkCaches(undefined)).toBe(false);
  });
});
