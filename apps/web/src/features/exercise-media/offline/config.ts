/**
 * Offline cache of the exercise media (section 15.5). The service worker config (`astro.config.mjs`) and
 * the page pre-download use the same values, so the worker serves what the page stored.
 * Keep this file free of imports: `astro.config.mjs` loads it.
 */

/** The Cache API cache of the media. The runtime route of the service worker uses the same name. */
export const MEDIA_CACHE_NAME = 'exercise-media';

/**
 * The URLs of the processed media in the public bucket: `.../ex/{sha256}/{variant}.{ext}` (section 15.3).
 * The pattern matches from the start of the URL, because Workbox needs that for a cross-origin route.
 * It does not depend on the CDN host, so it also matches the local storage route of the API in dev.
 */
export const MEDIA_URL_PATTERN =
  /^https?:\/\/[^?#]+\/ex\/[0-9a-f]{64}\/(?:(?:thumb|full|poster)\.webp|video\.mp4)$/;

const MIB = 1024 * 1024;

/** Section 15.5: the size limit of the media cache. The planner keeps the pre-download below it. */
export const MEDIA_CACHE_MAX_BYTES = 300 * MIB;

/**
 * Workbox `ExpirationPlugin` has no byte limit, only an entry limit. 300 MB / 1500 entries leaves about
 * 200 KB for each entry: thumbnails and images are smaller, videos are larger and fewer.
 */
export const MEDIA_CACHE_MAX_ENTRIES = 1500;

/** Section 15.5: without the Network Information API (iPhone), all videos download when they total less. */
export const SMALL_TOTAL_BYTES = 50 * MIB;
