import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { REPDB_BASE_URL } from '@personallife/contracts';

/**
 * Read access to the files of the pinned RepDB commit (section 15.2.1): `exercises.json`,
 * `LICENSE-DATA.md`, and the flat images. The order is: the source directory (tests and offline runs),
 * else the cache directory, else the download (which then fills the cache).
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
  /** The download cache. */
  cacheDir: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

function isMissingFile(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 'ENOENT';
}

export class RepdbSnapshot {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: RepdbSnapshotOptions) {
    this.baseUrl = (options.baseUrl ?? REPDB_BASE_URL).replace(/\/$/, '');
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  /** The bytes of one file. Throws `RepdbFetchError` when the file is not available. */
  async read(filePath: string): Promise<Buffer> {
    if (!REPDB_SNAPSHOT_PATH.test(filePath)) {
      throw new RepdbFetchError(filePath, null, `Refused RepDB path: ${filePath}`);
    }
    if (this.options.sourceDir) return this.readLocal(this.options.sourceDir, filePath);
    const cached = path.join(this.options.cacheDir, filePath);
    try {
      return await readFile(cached);
    } catch (error) {
      if (!isMissingFile(error)) {
        throw new RepdbFetchError(filePath, null, `Cache read failed: ${filePath}`, {
          cause: error,
        });
      }
    }
    const body = await this.download(filePath);
    try {
      await mkdir(path.dirname(cached), { recursive: true });
      await writeFile(cached, body);
    } catch (error) {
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
