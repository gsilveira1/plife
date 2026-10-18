import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { REPDB_BASE_URL } from '@personallife/contracts';
import { RepdbCache, RepdbCacheError } from './repdb-cache';
import type { RepdbCacheLogger } from './repdb-cache';

export { RepdbCacheError } from './repdb-cache';

/**
 * Read access to the files of the pinned RepDB commit (section 15.2.1): `exercises.json`,
 * `LICENSE-DATA.md`, and the flat images. The order is: the source directory (tests and offline runs),
 * else the cache directory (only a file that matches the SHA-256 manifest, R-S7), else the download
 * (which then fills the cache and the manifest).
 */

/** The only relative paths that the snapshot reads. A path builds a URL and a local file name. */
export const REPDB_SNAPSHOT_PATH =
  /^(?:exercises\.json|LICENSE-DATA\.md|images\/flat\/[a-z0-9][a-z0-9-]{0,120}\.webp)$/;

/** No file of the snapshot is larger: `exercises.json` is about 2.3 MB and an image about 20 KB. */
export const MAX_SNAPSHOT_FILE_BYTES = 20 * 1024 * 1024;

const DOWNLOAD_TIMEOUT_MS = 30_000;

/** A file of the snapshot that is not available. `status` is the HTTP status of a failed download. */
export class RepdbFetchError extends Error {
  constructor(
    readonly filePath: string,
    readonly status: number | null,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'RepdbFetchError';
  }
}

export interface RepdbSnapshotOptions {
  /** A local directory with the layout of the commit. When it is set, the snapshot never downloads. */
  sourceDir?: string | undefined;
  /** The download cache (R-S7: a private directory with a SHA-256 manifest, see `RepdbCache`). */
  cacheDir: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  logger?: RepdbCacheLogger;
}

function isMissingFile(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 'ENOENT';
}

export class RepdbSnapshot {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly cache: RepdbCache;

  constructor(private readonly options: RepdbSnapshotOptions) {
    this.baseUrl = (options.baseUrl ?? REPDB_BASE_URL).replace(/\/$/, '');
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.cache = new RepdbCache(options.cacheDir, options.logger);
  }

  /**
   * The bytes of one file. Throws `RepdbFetchError` when the file is not available, and
   * `RepdbCacheError` when the cache directory is not safe (before any download).
   */
  async read(filePath: string): Promise<Buffer> {
    if (!REPDB_SNAPSHOT_PATH.test(filePath)) {
      throw new RepdbFetchError(filePath, null, `Refused RepDB path: ${filePath}`);
    }
    if (this.options.sourceDir) return this.readLocal(this.options.sourceDir, filePath);
    let cached: Buffer | null;
    try {
      cached = await this.cache.get(filePath);
    } catch (error) {
      if (error instanceof RepdbCacheError) throw error;
      throw new RepdbFetchError(filePath, null, `Cache read failed: ${filePath}`, {
        cause: error,
      });
    }
    if (cached) return cached;
    const body = await this.download(filePath);
    try {
      await this.cache.put(filePath, body);
    } catch (error) {
      if (error instanceof RepdbCacheError) throw error;
      // R-A6: a cache that is not writable fails this file only (the caller counts the exercise).
      throw new RepdbFetchError(filePath, null, `Cache write failed: ${filePath}`, {
        cause: error,
      });
    }
    return body;
  }

  private async readLocal(dir: string, filePath: string): Promise<Buffer> {
    try {
      return await readFile(path.join(dir, filePath));
    } catch (error) {
      if (!isMissingFile(error)) throw error;
      throw new RepdbFetchError(filePath, null, `Not in the RepDB source directory: ${filePath}`, {
        cause: error,
      });
    }
  }

  private async download(filePath: string): Promise<Buffer> {
    const url = `${this.baseUrl}/${filePath}`;
    let response: Response;
    try {
      response = await this.fetchImpl(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
    } catch (error) {
      throw new RepdbFetchError(filePath, null, `Download failed: ${url}`, { cause: error });
    }
    if (!response.ok) {
      throw new RepdbFetchError(
        filePath,
        response.status,
        `Download failed: HTTP ${response.status} ${url}`,
      );
    }
    let body: Buffer;
    try {
      // R-A6: the time-out signal also stops a slow body, so the body read is inside the wrap.
      body = Buffer.from(await response.arrayBuffer());
    } catch (error) {
      throw new RepdbFetchError(filePath, response.status, `Body read failed: ${url}`, {
        cause: error,
      });
    }
    if (body.length > MAX_SNAPSHOT_FILE_BYTES) {
      throw new RepdbFetchError(filePath, response.status, `Download refused: too large: ${url}`);
    }
    return body;
  }
}
