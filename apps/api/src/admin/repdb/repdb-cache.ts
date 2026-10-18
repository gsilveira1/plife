import { createHash, randomBytes } from 'node:crypto';
import { chmod, lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';

/** The cache directory is not safe to use (a symbolic link, not a directory, or another owner). */
export class RepdbCacheError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RepdbCacheError';
  }
}

export interface RepdbCacheLogger {
  warn(data: Record<string, unknown>, message: string): void;
}

const MANIFEST_FILE = 'manifest.json';
const PRIVATE_DIR_MODE = 0o700;
const PRIVATE_FILE_MODE = 0o600;

const ManifestSchema = z.object({
  version: z.literal(1),
  files: z.record(z.string(), z.string().regex(/^[0-9a-f]{64}$/)),
});

export function sha256Of(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function isMissingFile(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 'ENOENT';
}

/** Writes a file through a temporary file and a rename, so that a reader never sees half a file. */
async function writeFileAtomic(target: string, bytes: Buffer | string): Promise<void> {
  const temporary = `${target}.tmp-${process.pid}-${randomBytes(4).toString('hex')}`;
  try {
    await writeFile(temporary, bytes, { mode: PRIVATE_FILE_MODE });
    await rename(temporary, target);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

/**
 * R-S7: the private download cache of the RepDB snapshot.
 * - The directory has mode 0700 and belongs to the user of the process. The cache refuses a symbolic
 *   link, a path that is not a directory, and a directory of a different user (`RepdbCacheError`). It
 *   changes the mode of an own directory that other users can read or write.
 * - `manifest.json` records the SHA-256 of each file at the first download. A cached file that is not in
 *   the manifest, or that has a different hash, is not used: the snapshot downloads it again (warning).
 * The fs errors go to the caller (the snapshot counts them as a failed file).
 */
export class RepdbCache {
  private ready: Promise<Map<string, string>> | null = null;
  private saving: Promise<void> = Promise.resolve();

  constructor(
    private readonly dir: string,
    private readonly logger?: RepdbCacheLogger,
  ) {}

  /** The cached bytes when they match the manifest, else null. */
  async get(filePath: string): Promise<Buffer | null> {
    const manifest = await this.prepare();
    let bytes: Buffer;
    try {
      bytes = await readFile(this.pathOf(filePath));
    } catch (error) {
      if (isMissingFile(error)) return null;
      throw error;
    }
    const expected = manifest.get(filePath);
    if (expected !== undefined && expected === sha256Of(bytes)) return bytes;
    this.logger?.warn(
      { filePath, reason: expected === undefined ? 'not in the manifest' : 'different SHA-256' },
      'repdb snapshot: the cached file does not match the manifest, download again',
    );
    return null;
  }

  /** Writes a downloaded file and records its SHA-256 in the manifest. */
  async put(filePath: string, bytes: Buffer): Promise<void> {
    const manifest = await this.prepare();
    const target = this.pathOf(filePath);
    await mkdir(path.dirname(target), { recursive: true, mode: PRIVATE_DIR_MODE });
    await writeFileAtomic(target, bytes);
    manifest.set(filePath, sha256Of(bytes));
    await this.saveManifest(manifest);
  }

  private pathOf(filePath: string): string {
    return path.join(this.dir, ...filePath.split('/'));
  }

  private prepare(): Promise<Map<string, string>> {
    this.ready ??= this.checkDirectory().then(() => this.loadManifest());
    return this.ready;
  }

  private async checkDirectory(): Promise<void> {
    await mkdir(this.dir, { recursive: true, mode: PRIVATE_DIR_MODE });
    const info = await lstat(this.dir);
    if (info.isSymbolicLink() || !info.isDirectory()) {
      throw new RepdbCacheError(`The RepDB cache is not a directory: ${this.dir}`);
    }
    const uid = process.getuid?.();
    if (uid !== undefined && info.uid !== uid) {
      throw new RepdbCacheError(`The RepDB cache belongs to a different user: ${this.dir}`);
    }
    if ((info.mode & 0o077) !== 0) {
      await chmod(this.dir, PRIVATE_DIR_MODE);
      this.logger?.warn(
        { dir: this.dir, mode: (info.mode & 0o777).toString(8) },
        'repdb snapshot: the cache directory was open to other users, the mode is now 0700',
      );
    }
  }

  private async loadManifest(): Promise<Map<string, string>> {
    let text: string;
    try {
      text = await readFile(path.join(this.dir, MANIFEST_FILE), 'utf8');
    } catch (error) {
      if (isMissingFile(error)) return new Map();
      throw error;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
    const result = ManifestSchema.safeParse(parsed);
    if (!result.success) {
      this.logger?.warn(
        { dir: this.dir },
        'repdb snapshot: the cache manifest is not valid, all the files are downloaded again',
      );
      return new Map();
    }
    return new Map(Object.entries(result.data.files));
  }

  /** The pool workers write the manifest one after the other (the last write has all the entries). */
  private saveManifest(manifest: Map<string, string>): Promise<void> {
    const write = async (): Promise<void> => {
      const files = Object.fromEntries(
        [...manifest.entries()].sort(([a], [b]) => a.localeCompare(b)),
      );
      await writeFileAtomic(
        path.join(this.dir, MANIFEST_FILE),
        `${JSON.stringify({ version: 1, files }, null, 2)}\n`,
      );
    };
    const next = this.saving.catch(() => undefined).then(write);
    this.saving = next;
    return next;
  }
}
