import { describe, expect, it } from 'vitest';
import { loadConfig } from './app-config';

const BASE = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  JWT_PRIVATE_KEY: 'private',
  JWT_PUBLIC_KEY: 'public',
  PUBLIC_WEB_URL: 'http://localhost:4321',
  ENCRYPTION_MASTER_KEY: Buffer.alloc(32, 1).toString('base64'),
};

const S3 = {
  MEDIA_STORAGE: 's3',
  S3_REGION: 'auto',
  S3_BUCKET: 'personallife-private',
  S3_ACCESS_KEY_ID: 'key',
  S3_SECRET_ACCESS_KEY: 'secret',
  MEDIA_RAW_BUCKET: 'personallife-media-raw',
  MEDIA_PUBLIC_BUCKET: 'personallife-media-public',
  MEDIA_PUBLIC_BASE_URL: 'https://media.personallife.test/',
};

describe('loadConfig: exercise media (patch 1)', () => {
  it('has the retention defaults of section 15.3 and no ffmpeg path', () => {
    const config = loadConfig({ ...BASE });
    expect(config.MEDIA_RAW_RETENTION_DAYS).toBe(30);
    expect(config.MEDIA_DELETED_RETENTION_DAYS).toBe(30);
    expect(config.FFMPEG_PATH).toBeUndefined();
  });

  it('R-S3: limits the items in processing for each tenant to 10 by default', () => {
    expect(loadConfig({ ...BASE }).MEDIA_MAX_IN_FLIGHT_PER_TENANT).toBe(10);
    expect(
      loadConfig({ ...BASE, MEDIA_MAX_IN_FLIGHT_PER_TENANT: '3' }).MEDIA_MAX_IN_FLIGHT_PER_TENANT,
    ).toBe(3);
    expect(() => loadConfig({ ...BASE, MEDIA_MAX_IN_FLIGHT_PER_TENANT: '0' })).toThrow(
      /MEDIA_MAX_IN_FLIGHT_PER_TENANT/,
    );
  });

  it('reads the retention days and the ffmpeg path', () => {
    const config = loadConfig({
      ...BASE,
      MEDIA_RAW_RETENTION_DAYS: '7',
      MEDIA_DELETED_RETENTION_DAYS: '45',
      FFMPEG_PATH: '/usr/bin/ffmpeg',
    });
    expect(config.MEDIA_RAW_RETENTION_DAYS).toBe(7);
    expect(config.MEDIA_DELETED_RETENTION_DAYS).toBe(45);
    expect(config.FFMPEG_PATH).toBe('/usr/bin/ffmpeg');
  });

  it.each(['0', '-1', 'x'])('refuses the retention value %s', (value) => {
    expect(() => loadConfig({ ...BASE, MEDIA_RAW_RETENTION_DAYS: value })).toThrow(
      /MEDIA_RAW_RETENTION_DAYS/,
    );
  });

  it('serves the public bucket from the local route in local mode', () => {
    expect(loadConfig({ ...BASE }).mediaPublicBaseUrl).toBe(
      'http://localhost:3000/v1/media/local/public',
    );
    expect(
      loadConfig({ ...BASE, PUBLIC_API_URL: 'http://api.local:8080/' }).mediaPublicBaseUrl,
    ).toBe('http://api.local:8080/v1/media/local/public');
  });

  it('uses the CDN base URL without the trailing slash in s3 mode', () => {
    const config = loadConfig({ ...BASE, ...S3 });
    expect(config.mediaPublicBaseUrl).toBe('https://media.personallife.test');
    expect(config.MEDIA_RAW_BUCKET).toBe('personallife-media-raw');
    expect(config.MEDIA_PUBLIC_BUCKET).toBe('personallife-media-public');
  });

  it.each(['MEDIA_RAW_BUCKET', 'MEDIA_PUBLIC_BUCKET', 'MEDIA_PUBLIC_BASE_URL'] as const)(
    'requires %s when MEDIA_STORAGE=s3',
    (name) => {
      expect(() => loadConfig({ ...BASE, ...S3, [name]: '' })).toThrow(
        new RegExp(`${name} is required when MEDIA_STORAGE=s3`),
      );
    },
  );

  it('refuses a public bucket that is also a private bucket', () => {
    expect(() =>
      loadConfig({ ...BASE, ...S3, MEDIA_PUBLIC_BUCKET: 'personallife-private' }),
    ).toThrow(/MEDIA_PUBLIC_BUCKET must differ/);
    expect(() =>
      loadConfig({ ...BASE, ...S3, MEDIA_PUBLIC_BUCKET: 'personallife-media-raw' }),
    ).toThrow(/MEDIA_PUBLIC_BUCKET must differ/);
  });

  it('refuses a public base URL that is not http or https', () => {
    expect(() => loadConfig({ ...BASE, ...S3, MEDIA_PUBLIC_BASE_URL: 'ftp://media.test' })).toThrow(
      /MEDIA_PUBLIC_BASE_URL/,
    );
  });
});
