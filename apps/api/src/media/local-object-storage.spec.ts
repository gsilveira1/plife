import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LocalObjectStorage } from './local-object-storage';
import { buildObjectKey, publicMediaKey, rawMediaKey } from './media-keys';

const TENANT = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f61';

describe('LocalObjectStorage', () => {
  let directory: string;
  let storage: LocalObjectStorage;
  let now = new Date('2026-10-17T12:00:00Z');

  beforeAll(async () => {
    directory = await mkdtemp(path.join(os.tmpdir(), 'pl-media-'));
    storage = new LocalObjectStorage({
      directory,
      publicApiUrl: 'http://localhost:3000/',
      signingKey: Buffer.alloc(32, 7),
      now: () => now,
    });
  });

  afterAll(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('signs an upload URL that the verify method accepts for the same method and key', async () => {
    const key = buildObjectKey(TENANT, 'POSTURE_PHOTO', 'image/jpeg');
    const upload = await storage.presignUpload({
      key,
      contentType: 'image/jpeg',
      sizeBytes: 10,
      expiresInSeconds: 900,
    });
    const url = new URL(upload.url);
    expect(url.pathname).toBe(`/v1/media/local/${key}`);
    expect(upload.headers).toEqual({ 'content-type': 'image/jpeg' });
    expect(upload.expiresAt.toISOString()).toBe('2026-10-17T12:15:00.000Z');
    const exp = url.searchParams.get('exp')!;
    const sig = url.searchParams.get('sig')!;
    expect(storage.verify('PUT', key, exp, sig)).toBe(true);
    expect(storage.verify('GET', key, exp, sig)).toBe(false);
    expect(storage.verify('PUT', key.replace('.jpg', '.png'), exp, sig)).toBe(false);
    expect(storage.verify('PUT', key, exp, `${sig.slice(0, -1)}x`)).toBe(false);
    expect(storage.verify('PUT', key, undefined, sig)).toBe(false);
  });

  it('rejects an expired URL', async () => {
    const key = buildObjectKey(TENANT, 'POSTURE_PHOTO', 'image/png');
    const url = new URL(await storage.presignRead(key, 60));
    const exp = url.searchParams.get('exp')!;
    const sig = url.searchParams.get('sig')!;
    expect(storage.verify('GET', key, exp, sig)).toBe(true);
    now = new Date(now.getTime() + 61_000);
    expect(storage.verify('GET', key, exp, sig)).toBe(false);
  });

  it('writes, reads, and deletes a file under the directory; a bad key never touches the disk', async () => {
    const key = buildObjectKey(TENANT, 'EXERCISE_MEDIA', 'video/mp4');
    expect(await storage.exists(key)).toBe(false);
    await storage.write(key, Buffer.from('abc'));
    expect(await storage.exists(key)).toBe(true);
    expect((await storage.read(key))?.toString()).toBe('abc');
    await storage.deleteObject(key);
    expect(await storage.read(key)).toBeNull();
    await expect(storage.write('../escape.txt', Buffer.from('x'))).rejects.toThrow(
      'Invalid object key',
    );
  });

  describe('buckets (patch 1)', () => {
    const MEDIA = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f99';
    const SHA = 'b'.repeat(64);

    it('signs an upload into the raw bucket and refuses a key of another bucket', async () => {
      const key = rawMediaKey(TENANT, MEDIA, 'video/quicktime');
      const upload = await storage.presignUpload({
        bucket: 'raw',
        key,
        contentType: 'video/quicktime',
        sizeBytes: 10,
        expiresInSeconds: 60,
      });
      const url = new URL(upload.url);
      expect(url.pathname).toBe(`/v1/media/local/${key}`);
      expect(
        storage.verify('PUT', key, url.searchParams.get('exp')!, url.searchParams.get('sig')!),
      ).toBe(true);
      await expect(
        storage.presignUpload({
          key,
          contentType: 'video/quicktime',
          sizeBytes: 10,
          expiresInSeconds: 60,
        }),
      ).rejects.toThrow('Invalid object key for the private bucket');
      await expect(storage.presignRead(key, 60)).rejects.toThrow('Invalid object key');
    });

    it('lets the worker read a raw original and write a public variant', async () => {
      const rawKey = rawMediaKey(null, MEDIA, 'image/png');
      expect(await storage.getObject('raw', rawKey)).toBeNull();
      expect(await storage.headObject('raw', rawKey)).toBeNull();
      await storage.putObject({
        bucket: 'raw',
        key: rawKey,
        body: Buffer.from('png!'),
        contentType: 'image/png',
      });
      expect((await storage.getObject('raw', rawKey))?.toString()).toBe('png!');
      expect(await storage.headObject('raw', rawKey)).toEqual({
        sizeBytes: 4,
        contentType: 'image/png',
      });

      const publicKey = publicMediaKey(SHA, 'thumb');
      await storage.putObject({
        bucket: 'public',
        key: publicKey,
        body: Buffer.from('webp'),
        contentType: 'image/webp',
      });
      expect(await storage.headObject('public', publicKey)).toEqual({
        sizeBytes: 4,
        contentType: 'image/webp',
      });
      await storage.deleteObject(publicKey, 'public');
      expect(await storage.getObject('public', publicKey)).toBeNull();
      await storage.deleteObject(rawKey, 'raw');
      expect(await storage.getObject('raw', rawKey)).toBeNull();
    });

    it('never writes a private or raw key into the public bucket', async () => {
      const privateKey = buildObjectKey(TENANT, 'POSTURE_PHOTO', 'image/png');
      await expect(
        storage.putObject({
          bucket: 'public',
          key: privateKey,
          body: Buffer.from('x'),
          contentType: 'image/png',
        }),
      ).rejects.toThrow('Invalid object key for the public bucket');
      await expect(
        storage.getObject('public', rawMediaKey(TENANT, MEDIA, 'image/png')),
      ).rejects.toThrow('Invalid object key for the public bucket');
      expect(await storage.exists(privateKey)).toBe(false);
    });
  });
});
