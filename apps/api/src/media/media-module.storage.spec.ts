import { describe, expect, it } from 'vitest';
import { MediaDisabledError } from '../common/errors/domain-error';
import { loadConfig } from '../config/app-config';
import { DisabledObjectStorage } from './disabled-object-storage';
import { LocalObjectStorage } from './local-object-storage';
import { createObjectStorage } from './media.module';
import { S3ObjectStorage } from './s3-object-storage';

const BASE = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  JWT_PRIVATE_KEY: 'private',
  JWT_PUBLIC_KEY: 'public',
  PUBLIC_WEB_URL: 'http://localhost:4321',
  ENCRYPTION_MASTER_KEY: Buffer.alloc(32, 1).toString('base64'),
  LOG_LEVEL: 'silent',
};

const S3 = {
  MEDIA_STORAGE: 's3',
  S3_REGION: 'auto',
  S3_BUCKET: 'personallife-private',
  S3_ACCESS_KEY_ID: 'key',
  S3_SECRET_ACCESS_KEY: 'secret',
  MEDIA_RAW_BUCKET: 'personallife-media-raw',
  MEDIA_PUBLIC_BUCKET: 'personallife-media-public',
  MEDIA_PUBLIC_BASE_URL: 'https://media.personallife.test',
};

describe('createObjectStorage (patch 2: MEDIA_ENABLED)', () => {
  it('creates the S3 adapter or the local adapter when the media is on', () => {
    expect(createObjectStorage(loadConfig({ ...BASE, ...S3 }))).toBeInstanceOf(S3ObjectStorage);
    expect(createObjectStorage(loadConfig({ ...BASE }))).toBeInstanceOf(LocalObjectStorage);
  });

  it('creates no S3 adapter and no local adapter when the media is off', () => {
    for (const env of [
      { ...BASE, MEDIA_ENABLED: 'false' },
      { ...BASE, ...S3, MEDIA_ENABLED: 'false' },
      { ...BASE, NODE_ENV: 'production', MEDIA_ENABLED: 'false' },
    ]) {
      expect(createObjectStorage(loadConfig(env))).toBeInstanceOf(DisabledObjectStorage);
    }
  });
});

describe('DisabledObjectStorage', () => {
  const storage = new DisabledObjectStorage();

  it.each([
    ['presignUpload', () => storage.presignUpload()],
    ['presignRead', () => storage.presignRead()],
    ['deleteObject', () => storage.deleteObject()],
    ['getObject', () => storage.getObject()],
    ['headObject', () => storage.headObject()],
    ['putObject', () => storage.putObject()],
  ])('%s fails with 503 MEDIA_DISABLED', async (_name, call) => {
    const error = await call().catch((failure: unknown) => failure);
    expect(error).toBeInstanceOf(MediaDisabledError);
    expect(error).toMatchObject({ code: 'MEDIA_DISABLED', status: 503 });
  });
});
