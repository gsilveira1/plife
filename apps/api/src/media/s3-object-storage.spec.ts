import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { describe, expect, it, vi } from 'vitest';
import { buildObjectKey, publicMediaKey, rawMediaKey } from './media-keys';
import { PUBLIC_MEDIA_CACHE_CONTROL } from './object-storage.port';
import { S3ObjectStorage } from './s3-object-storage';
import type { S3BucketNames } from './s3-object-storage';

const TENANT = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f61';
const MEDIA = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f99';
const SHA = 'c'.repeat(64);
const BUCKETS: S3BucketNames = { private: 'pl-private', raw: 'pl-raw', public: 'pl-public' };

/** A real client (the presigner signs offline) with a fake `send`. */
function setup(buckets: S3BucketNames = BUCKETS) {
  const client = new S3Client({
    region: 'auto',
    endpoint: 'http://localhost:9000',
    forcePathStyle: true,
    credentials: { accessKeyId: 'key', secretAccessKey: 'secret' },
  });
  const send = vi.spyOn(client, 'send');
  const storage = new S3ObjectStorage({
    buckets,
    region: 'auto',
    accessKeyId: 'key',
    secretAccessKey: 'secret',
    forcePathStyle: true,
    client,
    now: () => new Date('2026-10-18T10:00:00Z'),
  });
  return { storage, send };
}

function notFound(name: string): Error {
  return Object.assign(new Error(name), { name, $metadata: { httpStatusCode: 404 } });
}

describe('S3ObjectStorage', () => {
  it('signs an upload into the raw bucket with the exact size and the content type', async () => {
    const { storage } = setup();
    const key = rawMediaKey(TENANT, MEDIA, 'video/mp4');
    const upload = await storage.presignUpload({
      bucket: 'raw',
      key,
      contentType: 'video/mp4',
      sizeBytes: 1234,
      expiresInSeconds: 900,
    });
    const url = new URL(upload.url);
    expect(url.pathname).toBe(`/pl-raw/${key}`);
    expect(url.searchParams.get('X-Amz-SignedHeaders')).toContain('content-length');
    expect(upload.headers).toEqual({ 'content-type': 'video/mp4' });
    expect(upload.expiresAt.toISOString()).toBe('2026-10-18T10:15:00.000Z');
  });

  it('keeps the private bucket as the default of the old callers', async () => {
    const { storage, send } = setup();
    const key = buildObjectKey(TENANT, 'POSTURE_PHOTO', 'image/png');
    expect(new URL(await storage.presignRead(key, 60)).pathname).toBe(`/pl-private/${key}`);
    send.mockResolvedValueOnce({} as never);
    await storage.deleteObject(key);
    const command = send.mock.calls[0]![0] as DeleteObjectCommand;
    expect(command).toBeInstanceOf(DeleteObjectCommand);
    expect(command.input).toEqual({ Bucket: 'pl-private', Key: key });
  });

  it('writes a public variant with the immutable cache header', async () => {
    const { storage, send } = setup();
    send.mockResolvedValueOnce({} as never);
    const key = publicMediaKey(SHA, 'video');
    await storage.putObject({
      bucket: 'public',
      key,
      body: Buffer.from('mp4'),
      contentType: 'video/mp4',
    });
    const command = send.mock.calls[0]![0] as PutObjectCommand;
    expect(command).toBeInstanceOf(PutObjectCommand);
    expect(command.input).toMatchObject({
      Bucket: 'pl-public',
      Key: key,
      ContentType: 'video/mp4',
      ContentLength: 3,
      CacheControl: PUBLIC_MEDIA_CACHE_CONTROL,
    });
  });

  it('writes a raw object without a cache header unless the caller gives one', async () => {
    const { storage, send } = setup();
    send.mockResolvedValue({} as never);
    const key = rawMediaKey(null, MEDIA, 'image/png');
    await storage.putObject({
      bucket: 'raw',
      key,
      body: Buffer.from('x'),
      contentType: 'image/png',
    });
    expect((send.mock.calls[0]![0] as PutObjectCommand).input.CacheControl).toBeUndefined();
  });

  it('reads the bytes of a raw original, and gives null when the object does not exist', async () => {
    const { storage, send } = setup();
    const key = rawMediaKey(TENANT, MEDIA, 'image/jpeg');
    send.mockResolvedValueOnce({
      Body: { transformToByteArray: async () => new Uint8Array([1, 2, 3]) },
    } as never);
    expect(await storage.getObject('raw', key)).toEqual(Buffer.from([1, 2, 3]));
    const command = send.mock.calls[0]![0] as GetObjectCommand;
    expect(command).toBeInstanceOf(GetObjectCommand);
    expect(command.input).toEqual({ Bucket: 'pl-raw', Key: key });
    send.mockRejectedValueOnce(notFound('NoSuchKey'));
    expect(await storage.getObject('raw', key)).toBeNull();
  });

  it('gives the size and the type of an object, or null', async () => {
    const { storage, send } = setup();
    const key = rawMediaKey(TENANT, MEDIA, 'image/jpeg');
    send.mockResolvedValueOnce({ ContentLength: 42, ContentType: 'image/jpeg' } as never);
    expect(await storage.headObject('raw', key)).toEqual({
      sizeBytes: 42,
      contentType: 'image/jpeg',
    });
    expect(send.mock.calls[0]![0]).toBeInstanceOf(HeadObjectCommand);
    send.mockRejectedValueOnce(notFound('NotFound'));
    expect(await storage.headObject('raw', key)).toBeNull();
  });

  it('does not hide the other storage errors', async () => {
    const { storage, send } = setup();
    send.mockRejectedValueOnce(Object.assign(new Error('denied'), { name: 'AccessDenied' }));
    await expect(storage.getObject('raw', rawMediaKey(TENANT, MEDIA, 'image/png'))).rejects.toThrow(
      'denied',
    );
  });

  it('refuses a key of another bucket and a bucket that is not configured, before any call', async () => {
    const { storage, send } = setup({ private: 'pl-private' });
    await expect(
      storage.putObject({
        bucket: 'public',
        key: buildObjectKey(TENANT, 'POSTURE_PHOTO', 'image/png'),
        body: Buffer.from('x'),
        contentType: 'image/png',
      }),
    ).rejects.toThrow('Invalid object key for the public bucket');
    await expect(storage.getObject('raw', rawMediaKey(TENANT, MEDIA, 'image/png'))).rejects.toThrow(
      'The raw bucket is not configured',
    );
    expect(send).not.toHaveBeenCalled();
  });
});
