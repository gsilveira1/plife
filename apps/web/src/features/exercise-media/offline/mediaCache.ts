/**
 * Page side of the offline media cache (section 15.5). The page puts the files in the Cache API cache
 * `exercise-media`; the service worker serves them from the same cache (`CacheFirst`).
 */
import { MEDIA_CACHE_NAME } from './config.ts';
import type { PlannedAsset } from './planner.ts';

export interface CacheDeps {
  /** Undefined when the browser has no Cache API (old browser, private mode, or tests). */
  caches?: CacheStorage;
  fetch?: typeof fetch;
}

function cacheStorage(deps: CacheDeps): CacheStorage | undefined {
  if (deps.caches) return deps.caches;
  return typeof caches === 'undefined' ? undefined : caches;
}

/** True when the browser can keep media offline. */
export function hasCacheApi(deps: CacheDeps = {}): boolean {
  return cacheStorage(deps) !== undefined;
}

/**
 * Removes the cached files that are not in the active sheet (a new sheet, or media that the trainer
 * removed, RN41). Returns the number of removed files.
 */
export async function pruneMediaCache(
  keep: ReadonlySet<string>,
  deps: CacheDeps = {},
): Promise<number> {
  const storage = cacheStorage(deps);
  if (!storage) return 0;
  const cache = await storage.open(MEDIA_CACHE_NAME);
  const requests = await cache.keys();
  let removed = 0;
  for (const request of requests) {
    if (keep.has(request.url)) continue;
    if (await cache.delete(request)) removed += 1;
  }
  return removed;
}

export interface PredownloadProgress {
  done: number;
  total: number;
}

export interface PredownloadResult {
  /** Files that were already in the cache (cache hits). */
  hits: number;
  downloaded: number;
  failed: number;
  /** The bytes of the planned files that are in the cache after the run. */
  cachedBytes: number;
  /** True when the browser refused to store more (quota). The run stops. */
  quotaExceeded: boolean;
  aborted: boolean;
}

export interface PredownloadOptions extends CacheDeps {
  signal?: AbortSignal;
  onProgress?: (progress: PredownloadProgress) => void;
  /** Parallel downloads. Small, so the downloads do not slow down the page on a weak connection. */
  concurrency?: number;
}

function isQuotaError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'QuotaExceededError';
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

/**
 * Downloads the planned files into the media cache, in plan order. A file in the cache is not downloaded
 * again. Only a full `200` response is stored (Safari plays a video from the cache only from a full
 * response, through the `RangeRequestsPlugin` of the service worker). A failed file does not stop the run.
 */
export async function predownloadAssets(
  assets: readonly PlannedAsset[],
  options: PredownloadOptions = {},
): Promise<PredownloadResult> {
  const result: PredownloadResult = {
    hits: 0,
    downloaded: 0,
    failed: 0,
    cachedBytes: 0,
    quotaExceeded: false,
    aborted: false,
  };
  const storage = cacheStorage(options);
  if (!storage || assets.length === 0) return result;
  const fetchImpl = options.fetch ?? ((input, init) => fetch(input, init));
  const cache = await storage.open(MEDIA_CACHE_NAME);
  let next = 0;
  let done = 0;
  const stopped = () => result.quotaExceeded || options.signal?.aborted === true;

  async function one(asset: PlannedAsset): Promise<void> {
    // `ignoreVary`: a CDN can send `Vary: Origin`; the image requests of the page have no Origin.
    if (await cache.match(asset.url, { ignoreVary: true })) {
      result.hits += 1;
      result.cachedBytes += asset.bytes;
      return;
    }
    const response = await fetchImpl(asset.url, {
      mode: 'cors',
      credentials: 'omit',
      signal: options.signal,
    });
    if (response.status !== 200) {
      result.failed += 1;
      console.warn('[media] pre-download refused', { status: response.status, role: asset.role });
      return;
    }
    await cache.put(asset.url, response);
    result.downloaded += 1;
    result.cachedBytes += asset.bytes;
  }

  async function worker(): Promise<void> {
    while (!stopped() && next < assets.length) {
      const asset = assets[next]!;
      next += 1;
      try {
        await one(asset);
      } catch (error) {
        if (isQuotaError(error)) result.quotaExceeded = true;
        else if (isAbortError(error)) result.aborted = true;
        else {
          result.failed += 1;
          console.warn('[media] pre-download failed', { role: asset.role, error });
        }
      }
      done += 1;
      options.onProgress?.({ done, total: assets.length });
    }
  }

  const workers = Math.max(1, Math.min(options.concurrency ?? 3, assets.length));
  await Promise.all(Array.from({ length: workers }, () => worker()));
  if (options.signal?.aborted) result.aborted = true;
  return result;
}
