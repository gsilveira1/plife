import { describe, expect, it } from 'vitest';
import { MEDIA_UPLOAD_GRACE_MINUTES, jobGroupsOfRole, loadConfig } from './app-config';

const BASE = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  JWT_PRIVATE_KEY: 'private',
  JWT_PUBLIC_KEY: 'public',
  PUBLIC_WEB_URL: 'http://localhost:4321',
  ENCRYPTION_MASTER_KEY: Buffer.alloc(32, 1).toString('base64'),
};

describe('loadConfig: media worker (patch 1)', () => {
  it('uses the role all by default, so one local process runs all the jobs', () => {
    const config = loadConfig({ ...BASE });
    expect(config.JOBS_ROLE).toBe('all');
    expect(config.runsScheduledJobs).toBe(true);
    expect(config.runsMediaJobs).toBe(true);
  });

  it('gives the scheduled jobs to the role api and the media jobs to the role worker', () => {
    const api = loadConfig({ ...BASE, JOBS_ROLE: 'api' });
    expect([api.runsScheduledJobs, api.runsMediaJobs]).toEqual([true, false]);
    const worker = loadConfig({ ...BASE, JOBS_ROLE: 'worker' });
    expect([worker.runsScheduledJobs, worker.runsMediaJobs]).toEqual([false, true]);
    expect(jobGroupsOfRole('all')).toEqual(['scheduled', 'media']);
  });

  it('refuses an unknown role', () => {
    expect(() => loadConfig({ ...BASE, JOBS_ROLE: 'both' })).toThrow(/JOBS_ROLE/);
  });

  it('has safe defaults for the media schedules, the time-outs, and the limits', () => {
    const config = loadConfig({ ...BASE });
    expect(config.JOBS_CRON_MEDIA_SWEEP_PENDING).toBe('*/15 * * * *');
    expect(config.JOBS_CRON_MEDIA_PURGE_RAW).toBe('45 4 * * *');
    expect(config.JOBS_CRON_MEDIA_PURGE_DELETED).toBe('0 5 * * *');
    expect(config.MEDIA_PROCESS_TIMEOUT_SECONDS).toBe(120);
    expect(config.MEDIA_FFMPEG_MEMORY_MB).toBe(1024);
    expect(config.MEDIA_PROCESSING_STALE_MINUTES).toBe(15);
    expect(config.MEDIA_PENDING_SWEEP_AFTER_MINUTES).toBe(20);
    expect(config.MEDIA_WORKER_CONCURRENCY).toBe(1);
  });

  it('refuses a stale time-out that is not longer than the processing time-out', () => {
    expect(() =>
      loadConfig({
        ...BASE,
        MEDIA_PROCESS_TIMEOUT_SECONDS: '600',
        MEDIA_PROCESSING_STALE_MINUTES: '5',
      }),
    ).toThrow(/MEDIA_PROCESSING_STALE_MINUTES/);
  });

  it('patch 2: the default pending sweep time is the signed URL time plus the upload grace', () => {
    const config = loadConfig({ ...BASE });
    expect(config.MEDIA_PENDING_SWEEP_AFTER_MINUTES * 60).toBe(
      config.MEDIA_SIGNED_URL_TTL_SECONDS + MEDIA_UPLOAD_GRACE_MINUTES * 60,
    );
  });

  it('patch 2: refuses a pending sweep time shorter than the signed URL time plus the grace', () => {
    // A sweep before the end of the signed URL can process (and fail) an item while its upload runs.
    expect(() => loadConfig({ ...BASE, MEDIA_PENDING_SWEEP_AFTER_MINUTES: '19' })).toThrow(
      /MEDIA_PENDING_SWEEP_AFTER_MINUTES must be at least 20/,
    );
    expect(() =>
      loadConfig({
        ...BASE,
        MEDIA_SIGNED_URL_TTL_SECONDS: '3600',
        MEDIA_PENDING_SWEEP_AFTER_MINUTES: '60',
      }),
    ).toThrow(/MEDIA_PENDING_SWEEP_AFTER_MINUTES must be at least 65/);
    expect(
      loadConfig({
        ...BASE,
        MEDIA_SIGNED_URL_TTL_SECONDS: '3600',
        MEDIA_PENDING_SWEEP_AFTER_MINUTES: '65',
      }).MEDIA_PENDING_SWEEP_AFTER_MINUTES,
    ).toBe(65);
  });

  it('patch 2: rounds the minimum up when the signed URL time is not a whole number of minutes', () => {
    expect(() =>
      loadConfig({
        ...BASE,
        MEDIA_SIGNED_URL_TTL_SECONDS: '901',
        MEDIA_PENDING_SWEEP_AFTER_MINUTES: '20',
      }),
    ).toThrow(/at least 21/);
  });

  it('accepts 0 as "no memory limit" for ffmpeg', () => {
    expect(loadConfig({ ...BASE, MEDIA_FFMPEG_MEMORY_MB: '0' }).MEDIA_FFMPEG_MEMORY_MB).toBe(0);
  });
});
