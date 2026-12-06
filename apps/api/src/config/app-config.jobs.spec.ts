import { describe, expect, it } from 'vitest';
import { loadConfig } from './app-config';

const BASE = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  JWT_PRIVATE_KEY: 'private',
  JWT_PUBLIC_KEY: 'public',
  PUBLIC_WEB_URL: 'http://localhost:4321',
  ENCRYPTION_MASTER_KEY: Buffer.alloc(32, 1).toString('base64'),
};

describe('loadConfig: job runner', () => {
  it('enables the jobs by default, except when NODE_ENV=test', () => {
    expect(loadConfig({ ...BASE, NODE_ENV: 'development' }).jobsEnabled).toBe(true);
    expect(loadConfig({ ...BASE, NODE_ENV: 'test' }).jobsEnabled).toBe(false);
    expect(loadConfig({ ...BASE, NODE_ENV: 'test', JOBS_ENABLED: 'true' }).jobsEnabled).toBe(true);
    expect(
      loadConfig({ ...BASE, NODE_ENV: 'development', JOBS_ENABLED: 'false' }).jobsEnabled,
    ).toBe(false);
  });

  it('has safe defaults for the schedules and the retries', () => {
    const config = loadConfig({ ...BASE });
    expect(config.JOBS_CRON_ANAMNESIS_EXPIRE).toBe('5 * * * *');
    expect(config.JOBS_CRON_CLIENTS_ANONYMIZE).toBe('30 3 * * *');
    expect(config.JOBS_CRON_IDEMPOTENCY_PURGE).toBe('15 4 * * *');
    expect(config.JOBS_CRON_NOTICES_PURGE).toBe('25 4 * * *');
    expect(config.JOBS_RETRY_LIMIT).toBe(3);
    expect(config.CLIENT_RETENTION_DAYS).toBeUndefined();
  });

  it('refuses a schedule that is not a cron expression and a retry limit out of range', () => {
    expect(() => loadConfig({ ...BASE, JOBS_CRON_ANAMNESIS_EXPIRE: 'hourly' })).toThrow(
      /JOBS_CRON_ANAMNESIS_EXPIRE/,
    );
    expect(() => loadConfig({ ...BASE, JOBS_RETRY_LIMIT: '50' })).toThrow(/JOBS_RETRY_LIMIT/);
  });
});
