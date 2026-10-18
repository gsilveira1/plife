import { describe, expect, it, vi } from 'vitest';
import { variantUrl } from '../fixtures.ts';
import { MEDIA_CACHE_NAME } from './config.ts';
import { FakeCacheStorage } from './fakeCache.ts';
import { hasCacheApi, predownloadAssets, pruneMediaCache } from './mediaCache.ts';
import type { PlannedAsset } from './planner.ts';

function asset(seed: string, role: PlannedAsset['role'] = 'thumb', bytes = 100): PlannedAsset {
  return { url: variantUrl(seed, role), bytes, role, exerciseId: 'ex', ofWorkoutOfDay: true };
}

function okFetch() {
  return vi.fn(async () => new Response('bytes', { status: 200 }));
}

describe('predownloadAssets', () => {
  it('stores each file in the exercise-media cache and reports the progress', async () => {
    const storage = new FakeCacheStorage();
    const fetchMock = okFetch();
    const progress: number[] = [];
    const result = await predownloadAssets([asset('a'), asset('b', 'full', 300)], {
      caches: storage.asCacheStorage(),
      fetch: fetchMock,
      onProgress: (p) => progress.push(p.done),
    });
    expect(result).toEqual({
      hits: 0,
      downloaded: 2,
      failed: 0,
      cachedBytes: 400,
      quotaExceeded: false,
      aborted: false,
    });
    const cache = await storage.open(MEDIA_CACHE_NAME);
    expect([...cache.entries.keys()]).toEqual([variantUrl('a', 'thumb'), variantUrl('b', 'full')]);
    expect(progress).toEqual([1, 2]);
    expect(fetchMock).toHaveBeenCalledWith(
      variantUrl('a', 'thumb'),
      expect.objectContaining({ mode: 'cors', credentials: 'omit' }),
    );
  });

  it('counts a file that is already in the cache as a hit and does not download it again', async () => {
    const storage = new FakeCacheStorage();
    (await storage.open(MEDIA_CACHE_NAME)).entries.set(variantUrl('a', 'thumb'), new Response('x'));
    const fetchMock = okFetch();
    const result = await predownloadAssets([asset('a'), asset('b')], {
      caches: storage.asCacheStorage(),
      fetch: fetchMock,
    });
    expect(result.hits).toBe(1);
    expect(result.downloaded).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('stores only full 200 responses and continues after a failed file', async () => {
    const storage = new FakeCacheStorage();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(new Response('x', { status: 200 }));
    const result = await predownloadAssets([asset('a'), asset('b'), asset('c')], {
      caches: storage.asCacheStorage(),
      fetch: fetchMock,
      concurrency: 1,
    });
    expect(result).toMatchObject({ failed: 2, downloaded: 1 });
    expect([...(await storage.open(MEDIA_CACHE_NAME)).entries.keys()]).toEqual([
      variantUrl('c', 'thumb'),
    ]);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('stops when the browser refuses to store more (quota)', async () => {
    const storage = new FakeCacheStorage();
    (await storage.open(MEDIA_CACHE_NAME)).putError = new DOMException(
      'full',
      'QuotaExceededError',
    );
    const fetchMock = okFetch();
    const result = await predownloadAssets([asset('a'), asset('b'), asset('c')], {
      caches: storage.asCacheStorage(),
      fetch: fetchMock,
      concurrency: 1,
    });
    expect(result.quotaExceeded).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('stops when the run is aborted (the sheet changed)', async () => {
    const storage = new FakeCacheStorage();
    const controller = new AbortController();
    const fetchMock = vi.fn(async () => {
      controller.abort();
      return new Response('x', { status: 200 });
    });
    const result = await predownloadAssets([asset('a'), asset('b')], {
      caches: storage.asCacheStorage(),
      fetch: fetchMock,
      signal: controller.signal,
      concurrency: 1,
    });
    expect(result.aborted).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does nothing without the Cache API', async () => {
    expect(hasCacheApi({})).toBe(false);
    const result = await predownloadAssets([asset('a')], { fetch: okFetch() });
    expect(result.downloaded).toBe(0);
  });
});

describe('pruneMediaCache', () => {
  it('removes the files that left the active sheet and keeps the others', async () => {
    const storage = new FakeCacheStorage();
    const cache = await storage.open(MEDIA_CACHE_NAME);
    cache.entries.set(variantUrl('a', 'thumb'), new Response('x'));
    cache.entries.set(variantUrl('old', 'video'), new Response('x'));
    const removed = await pruneMediaCache(new Set([variantUrl('a', 'thumb')]), {
      caches: storage.asCacheStorage(),
    });
    expect(removed).toBe(1);
    expect([...cache.entries.keys()]).toEqual([variantUrl('a', 'thumb')]);
  });

  it('returns 0 without the Cache API', async () => {
    expect(await pruneMediaCache(new Set())).toBe(0);
  });
});
