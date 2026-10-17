import { createHmac, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseObjectKey } from './media-keys';
import { ObjectStoragePort } from './object-storage.port';
import type { PresignUploadInput, PresignedUpload } from './object-storage.port';

export type LocalMethod = 'PUT' | 'GET';

export interface LocalObjectStorageOptions {
  directory: string;
  /** Base URL of the API, for example `http://localhost:3000`. */
  publicApiUrl: string;
  /** Key of the HMAC signature of the URLs. Derived from the master key by the module. */
  signingKey: Buffer;
  now?: () => Date;
}

/**
 * Development and test adapter: the files live in a directory and the API itself serves
 * `PUT|GET /v1/media/local/<key>?exp=<epoch seconds>&sig=<hmac>`. The configuration refuses it in production.
 */
export class LocalObjectStorage extends ObjectStoragePort {
  readonly directory: string;
  private readonly publicApiUrl: string;
  private readonly signingKey: Buffer;
  private readonly now: () => Date;

  constructor(options: LocalObjectStorageOptions) {
    super();
    this.directory = path.resolve(options.directory);
    this.publicApiUrl = options.publicApiUrl.replace(/\/$/, '');
    this.signingKey = options.signingKey;
    this.now = options.now ?? (() => new Date());
  }

  presignUpload(input: PresignUploadInput): Promise<PresignedUpload> {
    const expiresAt = this.expiry(input.expiresInSeconds);
    return Promise.resolve({
      url: this.signedUrl('PUT', input.key, expiresAt),
      headers: { 'content-type': input.contentType },
      expiresAt,
    });
  }

  presignRead(key: string, expiresInSeconds: number): Promise<string> {
    return Promise.resolve(this.signedUrl('GET', key, this.expiry(expiresInSeconds)));
  }

  async deleteObject(key: string): Promise<void> {
    await rm(this.fileOf(key), { force: true });
  }

  /** Computes the signature of one URL. Exported for the tests of the controller. */
  signature(method: LocalMethod, key: string, expiresAtSeconds: number): string {
    return createHmac('sha256', this.signingKey)
      .update(`${method}\n${key}\n${expiresAtSeconds}`)
      .digest('base64url');
  }

  /** True when the signature matches and the URL has not expired. */
  verify(
    method: LocalMethod,
    key: string,
    exp: string | undefined,
    sig: string | undefined,
  ): boolean {
    if (!exp || !sig || !/^\d{1,12}$/.test(exp)) return false;
    const expiresAtSeconds = Number(exp);
    if (expiresAtSeconds * 1000 < this.now().getTime()) return false;
    const expected = Buffer.from(this.signature(method, key, expiresAtSeconds));
    const given = Buffer.from(sig);
    return expected.length === given.length && timingSafeEqual(expected, given);
  }

  async write(key: string, bytes: Buffer): Promise<void> {
    const file = this.fileOf(key);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, bytes);
  }

  async read(key: string): Promise<Buffer | null> {
    try {
      return await readFile(this.fileOf(key));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  async exists(key: string): Promise<boolean> {
    try {
      await stat(this.fileOf(key));
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw error;
    }
  }

  private signedUrl(method: LocalMethod, key: string, expiresAt: Date): string {
    const exp = Math.floor(expiresAt.getTime() / 1000);
    const sig = this.signature(method, key, exp);
    return `${this.publicApiUrl}/v1/media/local/${key}?exp=${exp}&sig=${sig}`;
  }

  private expiry(seconds: number): Date {
    return new Date(this.now().getTime() + seconds * 1000);
  }

  /** The key is validated against the canonical shape, so the path cannot leave the directory. */
  private fileOf(key: string): string {
    if (!parseObjectKey(key)) throw new Error('Invalid object key');
    return path.join(this.directory, ...key.split('/'));
  }
}
