import { describe, expect, it } from 'vitest';
import { loadConfig } from './app-config';

const BASE_ENV = {
  DATABASE_URL: 'postgresql://pl_api:x@localhost:5432/personallife',
  JWT_PRIVATE_KEY: 'private',
  JWT_PUBLIC_KEY: 'public',
  PUBLIC_WEB_URL: 'http://localhost:4321',
  ENCRYPTION_MASTER_KEY: Buffer.alloc(32, 1).toString('base64'),
};

describe('loadConfig: DATABASE_POOL_SIZE (review finding A4)', () => {
  it('uses 10 connections when the variable is not set', () => {
    expect(loadConfig({ ...BASE_ENV }).DATABASE_POOL_SIZE).toBe(10);
  });

  it('reads the pool size from the environment', () => {
    expect(loadConfig({ ...BASE_ENV, DATABASE_POOL_SIZE: '25' }).DATABASE_POOL_SIZE).toBe(25);
  });

  it.each(['0', '-1', '1.5', 'many', '1001'])('refuses the value %s', (value) => {
    expect(() => loadConfig({ ...BASE_ENV, DATABASE_POOL_SIZE: value })).toThrow(
      /DATABASE_POOL_SIZE/,
    );
  });
});

describe('loadConfig: empty values (a copy of .env.example)', () => {
  const EMPTY_OPTIONALS = {
    S3_ENDPOINT: '',
    S3_BUCKET: '',
    S3_ACCESS_KEY_ID: '',
    S3_SECRET_ACCESS_KEY: '',
    SEED_EXERCISES_FILE: '',
    OTEL_EXPORTER_OTLP_ENDPOINT: '',
    CORS_ALLOWED_ORIGINS: '',
  };

  it('reads an empty optional variable as not set', () => {
    const config = loadConfig({ ...BASE_ENV, ...EMPTY_OPTIONALS });
    expect(config.S3_ENDPOINT).toBeUndefined();
    expect(config.S3_BUCKET).toBeUndefined();
    expect(config.SEED_EXERCISES_FILE).toBeUndefined();
    expect(config.OTEL_EXPORTER_OTLP_ENDPOINT).toBeUndefined();
    expect(config.corsOrigins).toEqual(['http://localhost:4321']);
  });

  it('uses the default value when the variable is empty', () => {
    expect(loadConfig({ ...BASE_ENV, DATABASE_POOL_SIZE: '' }).DATABASE_POOL_SIZE).toBe(10);
  });

  it('refuses an empty required variable with its name', () => {
    expect(() => loadConfig({ ...BASE_ENV, ENCRYPTION_MASTER_KEY: '' })).toThrow(
      /ENCRYPTION_MASTER_KEY/,
    );
  });

  it('still requires the S3 settings when MEDIA_STORAGE=s3', () => {
    expect(() => loadConfig({ ...BASE_ENV, ...EMPTY_OPTIONALS, MEDIA_STORAGE: 's3' })).toThrow(
      /S3_BUCKET is required when MEDIA_STORAGE=s3/,
    );
  });
});

describe('loadConfig: e-mail transport (patch 2, section 16.4)', () => {
  it('uses the log transport by default', () => {
    const config = loadConfig({ ...BASE_ENV });
    expect(config.MAIL_TRANSPORT).toBe('log');
    expect(config.MAIL_SMTP_URL).toBeUndefined();
    expect(config.REGISTRATION_TTL_HOURS).toBe(24);
  });

  it('accepts the SMTP transport with an SMTP URL', () => {
    const config = loadConfig({
      ...BASE_ENV,
      MAIL_TRANSPORT: 'smtp',
      MAIL_SMTP_URL: 'smtp://localhost:1025',
    });
    expect(config.MAIL_SMTP_URL).toBe('smtp://localhost:1025');
  });

  it('refuses the SMTP transport without an SMTP URL', () => {
    expect(() => loadConfig({ ...BASE_ENV, MAIL_TRANSPORT: 'smtp' })).toThrow(
      /MAIL_SMTP_URL is required when MAIL_TRANSPORT=smtp/,
    );
  });

  it('refuses a URL that is not SMTP', () => {
    expect(() =>
      loadConfig({ ...BASE_ENV, MAIL_TRANSPORT: 'smtp', MAIL_SMTP_URL: 'http://localhost:8025' }),
    ).toThrow(/MAIL_SMTP_URL/);
  });
});

describe('loadConfig: MEDIA_ENABLED (patch 2, preview apps)', () => {
  const PRODUCTION = { ...BASE_ENV, NODE_ENV: 'production' };

  it('turns the media on by default and keeps the production checks', () => {
    expect(loadConfig({ ...BASE_ENV }).MEDIA_ENABLED).toBe(true);
    expect(() => loadConfig({ ...PRODUCTION })).toThrow(/MEDIA_STORAGE=local is not allowed/);
    expect(() => loadConfig({ ...PRODUCTION, MEDIA_STORAGE: 's3' })).toThrow(
      /S3_BUCKET is required/,
    );
  });

  it('does not require the media settings when the media is off', () => {
    expect(loadConfig({ ...PRODUCTION, MEDIA_ENABLED: 'false' }).MEDIA_ENABLED).toBe(false);
    expect(
      loadConfig({ ...PRODUCTION, MEDIA_ENABLED: 'false', MEDIA_STORAGE: 's3' }).MEDIA_ENABLED,
    ).toBe(false);
  });
});
