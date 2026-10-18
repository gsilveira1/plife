import { MEDIA_CACHE_NAME } from '../exercise-media/offline/config.ts';

/**
 * Runtime caches of the service worker that hold link data (`astro.config.mjs`, `runtimeCaching`).
 * The sheet URL is the same for every link, so the cache is cleared when the client leaves the page:
 * a different link on the same device never sees the stale sheet of another client (RN16).
 * The exercise media cache goes too (R-W15): up to 300 MB that the device does not need any more.
 */
export const LINK_RUNTIME_CACHES = ['link-sheet', MEDIA_CACHE_NAME] as const;

export async function clearLinkCaches(
  storage: CacheStorage | undefined = typeof caches === 'undefined' ? undefined : caches,
): Promise<boolean> {
  if (!storage) return false;
  try {
    const results = await Promise.all(LINK_RUNTIME_CACHES.map((name) => storage.delete(name)));
    return results.some(Boolean);
  } catch (error) {
    console.warn('[link] cannot clear the runtime caches', error);
    return false;
  }
}
