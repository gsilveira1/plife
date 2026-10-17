import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LocalObjectStorage } from './local-object-storage';
import { buildObjectKey } from './media-keys';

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
});
