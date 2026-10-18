import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { assertKeyOfBucket } from './media-keys';
import { ObjectStoragePort, cacheControlOf } from './object-storage.port';
import type {
  PresignUploadInput,
  PresignedUpload,
  PutObjectInput,
  SignedBucket,
  StorageBucket,
  StoredObjectInfo,
} from './object-storage.port';

/** The bucket name of each logical bucket. `raw` and `public` are required for the exercise media. */
export interface S3BucketNames {
  private: string;
  raw?: string | undefined;
  public?: string | undefined;
}

export interface S3ObjectStorageOptions {
  buckets: S3BucketNames;
  region: string;
  endpoint?: string | undefined;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
  now?: () => Date;
  /** Tests give a client with a fake `send`. */
  client?: S3Client;
}

/** True for the "no such object" answers of GetObject (`NoSuchKey`) and HeadObject (`NotFound`, 404). */
function isNotFound(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { name, $metadata } = error as { name?: string; $metadata?: { httpStatusCode?: number } };
  return name === 'NoSuchKey' || name === 'NotFound' || $metadata?.httpStatusCode === 404;
}

/** S3-compatible adapter: Tigris (Fly.io), MinIO, and AWS S3. Only pre-signed URLs; the API never proxies the bytes. */
export class S3ObjectStorage extends ObjectStoragePort {
  private readonly client: S3Client;
  private readonly buckets: S3BucketNames;
  private readonly now: () => Date;

  constructor(options: S3ObjectStorageOptions) {
    super();
    this.buckets = options.buckets;
    this.now = options.now ?? (() => new Date());
    this.client =
      options.client ??
      new S3Client({
        region: options.region,
        ...(options.endpoint ? { endpoint: options.endpoint } : {}),
        forcePathStyle: options.forcePathStyle,
        credentials: {
          accessKeyId: options.accessKeyId,
          secretAccessKey: options.secretAccessKey,
        },
      });
  }

  async presignUpload(input: PresignUploadInput): Promise<PresignedUpload> {
    const command = new PutObjectCommand({
      Bucket: this.target(input.bucket ?? 'private', input.key),
      Key: input.key,
      ContentType: input.contentType,
      ContentLength: input.sizeBytes,
    });
    const url = await getSignedUrl(this.client, command, { expiresIn: input.expiresInSeconds });
    return {
      url,
      headers: { 'content-type': input.contentType },
      expiresAt: new Date(this.now().getTime() + input.expiresInSeconds * 1000),
    };
  }

  async presignRead(
    key: string,
    expiresInSeconds: number,
    bucket: SignedBucket = 'private',
  ): Promise<string> {
    const command = new GetObjectCommand({ Bucket: this.target(bucket, key), Key: key });
    return await getSignedUrl(this.client, command, { expiresIn: expiresInSeconds });
  }

  async deleteObject(key: string, bucket: StorageBucket = 'private'): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.target(bucket, key), Key: key }));
  }

  async getObject(bucket: StorageBucket, key: string): Promise<Buffer | null> {
    try {
      const response = await this.client.send(
        new GetObjectCommand({ Bucket: this.target(bucket, key), Key: key }),
      );
      if (!response.Body) throw new Error('The storage returned an object without a body');
      return Buffer.from(await response.Body.transformToByteArray());
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  async headObject(bucket: StorageBucket, key: string): Promise<StoredObjectInfo | null> {
    try {
      const response = await this.client.send(
        new HeadObjectCommand({ Bucket: this.target(bucket, key), Key: key }),
      );
      return { sizeBytes: response.ContentLength ?? 0, contentType: response.ContentType ?? null };
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  async putObject(input: PutObjectInput): Promise<void> {
    const cacheControl = cacheControlOf(input);
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.target(input.bucket, input.key),
        Key: input.key,
        Body: input.body,
        ContentType: input.contentType,
        ContentLength: input.body.length,
        ...(cacheControl ? { CacheControl: cacheControl } : {}),
      }),
    );
  }

  /** The bucket name for a key. The key must have the shape of the bucket. */
  private target(bucket: StorageBucket, key: string): string {
    assertKeyOfBucket(bucket, key);
    const name = this.buckets[bucket];
    if (!name) throw new Error(`The ${bucket} bucket is not configured`);
    return name;
  }
}
