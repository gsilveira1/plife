import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildObjectKey, publicMediaKey, rawMediaKey } from '../../src/media/media-keys';
import { ObjectStoragePort, PUBLIC_MEDIA_CACHE_CONTROL } from '../../src/media/object-storage.port';
import { createTestApp, createTestDatabase } from './harness';
import type { TestApp, TestDatabase } from './harness';

const TENANT = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f61';
const MEDIA = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f99';
const SHA = 'd'.repeat(64);

/** Patch 1 (section 15.3): the local storage serves the raw and public buckets for development and tests. */
describe('local media buckets (patch 1)', () => {
  let db: TestDatabase;
  let app: TestApp;
  let storage: ObjectStoragePort;
  let mediaDir: string;

  beforeAll(async () => {
    db = await createTestDatabase();
    mediaDir = await mkdtemp(path.join(os.tmpdir(), 'pl-media-buckets-'));
    app = await createTestApp(db, {
      env: {
        MEDIA_STORAGE: 'local',
        MEDIA_LOCAL_DIR: mediaDir,
        PUBLIC_API_URL: 'http://localhost:3000',
      },
    });
    storage = app.app.get(ObjectStoragePort);
  });

  afterAll(async () => {
    await app.close();
    await db.drop();
    await rm(mediaDir, { recursive: true, force: true });
  });

  it('serves a public object without a signature, with the immutable cache header', async () => {
    const key = publicMediaKey(SHA, 'thumb');
    await storage.putObject({
      bucket: 'public',
      key,
      body: Buffer.from('webp'),
      contentType: 'image/webp',
    });
    const response = await request(app.http).get(`/v1/media/local/public/${key}`).expect(200);
    expect(response.headers['content-type']).toMatch(/^image\/webp/);
    expect(response.headers['cache-control']).toBe(PUBLIC_MEDIA_CACHE_CONTROL);
    expect(Buffer.from(response.body as Buffer).toString()).toBe('webp');
  });

  it('answers 404 without the long cache header for a missing public object', async () => {
    const response = await request(app.http)
      .get(`/v1/media/local/public/${publicMediaKey(SHA, 'video')}`)
      .expect(404);
    expect(response.headers['cache-control']).not.toBe(PUBLIC_MEDIA_CACHE_CONTROL);
  });

  it('never serves a private or raw key on the public route', async () => {
    const privateKey = buildObjectKey(TENANT, 'POSTURE_PHOTO', 'image/png');
    const rawKey = rawMediaKey(TENANT, MEDIA, 'image/png');
    await storage.putObject({
      bucket: 'raw',
      key: rawKey,
      body: Buffer.from('raw'),
      contentType: 'image/png',
    });
    await request(app.http).get(`/v1/media/local/public/${privateKey}`).expect(404);
    await request(app.http).get(`/v1/media/local/public/${rawKey}`).expect(404);
  });

  it('takes a signed upload into the raw bucket and refuses another content type', async () => {
    const key = rawMediaKey(null, MEDIA, 'video/quicktime');
    const upload = await storage.presignUpload({
      bucket: 'raw',
      key,
      contentType: 'video/quicktime',
      sizeBytes: 5,
      expiresInSeconds: 60,
    });
    const url = new URL(upload.url);
    await request(app.http)
      .put(`${url.pathname}${url.search}`)
      .set('content-type', 'video/mp4')
      .send(Buffer.from('movie'))
      .expect(400);
    await request(app.http)
      .put(`${url.pathname}${url.search}`)
      .set('content-type', 'video/quicktime')
      .send(Buffer.from('movie'))
      .expect(200);
    expect(await storage.headObject('raw', key)).toEqual({
      sizeBytes: 5,
      contentType: 'video/quicktime',
    });
  });

  it('refuses a signed URL for a public key (the public bucket takes no browser upload)', async () => {
    const key = publicMediaKey(SHA, 'full');
    await request(app.http).put(`/v1/media/local/${key}?exp=9999999999&sig=x`).expect(404);
    await request(app.http).get(`/v1/media/local/${key}?exp=9999999999&sig=x`).expect(404);
  });
});
