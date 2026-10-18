import { describe, expect, it, vi } from 'vitest';
import { Clock } from '../common/clock';
import { RunnerHealth } from '../common/health/runner-health';
import { loadConfig } from '../config/app-config';
import { FfmpegUnavailableError } from '../media/processing/ffmpeg-binary';
import type { MediaPipeline } from '../media/processing/media-pipeline';
import type { MediaProcessService } from '../media/processing/media-process.service';
import type { MediaSweepsService } from '../media/processing/media-sweeps.service';
import type { JobMetrics } from './job-runner';
import { MediaJobsService, releaseDelayMs } from './media-jobs.service';

const BASE = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://u:p@localhost:1/db',
  DATABASE_URL_ADMIN: 'postgresql://a:p@localhost:1/db',
  JWT_PRIVATE_KEY: 'private',
  JWT_PUBLIC_KEY: 'public',
  PUBLIC_WEB_URL: 'http://localhost:4321',
  ENCRYPTION_MASTER_KEY: Buffer.alloc(32, 1).toString('base64'),
  LOG_LEVEL: 'silent',
};

const METRICS: JobMetrics = { recordRun: () => undefined };

function service(
  env: Record<string, string>,
  strict: boolean,
  init = vi.fn(),
  processing = {} as MediaProcessService,
) {
  const pipeline = { init } as unknown as MediaPipeline;
  return new MediaJobsService(
    loadConfig({ ...BASE, ...env }),
    new Clock(),
    pipeline,
    processing,
    {} as MediaSweepsService,
    METRICS,
    new RunnerHealth(),
    strict,
  );
}

const noFfmpeg = () =>
  vi.fn().mockRejectedValue(new FfmpegUnavailableError([{ source: 'PATH', problem: 'ENOENT' }]));

describe('MediaJobsService start rules', () => {
  it('does not run the media jobs in the role api', async () => {
    const init = vi.fn();
    const subject = service({ JOBS_ROLE: 'api' }, false, init);
    await subject.onApplicationBootstrap();
    expect(subject.state).toBe('disabled');
    expect(init).not.toHaveBeenCalled();
  });

  it('stays disabled in the API when the jobs are off, but the strict worker refuses to start', async () => {
    const api = service({ JOBS_ROLE: 'all', JOBS_ENABLED: 'false' }, false);
    await api.onApplicationBootstrap();
    expect(api.state).toBe('disabled');
    const worker = service({ JOBS_ROLE: 'worker', JOBS_ENABLED: 'false' }, true);
    await expect(worker.onApplicationBootstrap()).rejects.toThrow(/JOBS_ENABLED/);
  });

  it('fails loudly in the worker when no ffmpeg binary works', async () => {
    const worker = service({ JOBS_ROLE: 'worker' }, true, noFfmpeg());
    await expect(worker.onApplicationBootstrap()).rejects.toBeInstanceOf(FfmpegUnavailableError);
    expect(worker.state).toBe('failed');
  });

  it('keeps the API up without the media jobs when no ffmpeg binary works (graceful degradation)', async () => {
    const api = service({ JOBS_ROLE: 'all' }, false, noFfmpeg());
    await expect(api.onApplicationBootstrap()).resolves.toBeUndefined();
    expect(api.state).toBe('failed');
  });

  it('needs the admin connection before it checks ffmpeg', async () => {
    const init = vi.fn();
    const worker = service({ JOBS_ROLE: 'worker', DATABASE_URL_ADMIN: '' }, true, init);
    await expect(worker.onApplicationBootstrap()).rejects.toThrow(/DATABASE_URL_ADMIN/);
    expect(init).not.toHaveBeenCalled();
  });

  it('patch 2: starts no media job with MEDIA_ENABLED=false, also in the strict worker', async () => {
    for (const [role, strict] of [
      ['worker', true],
      ['all', false],
    ] as const) {
      const init = vi.fn();
      // No admin connection and no ffmpeg: the worker of a preview app has neither.
      const subject = service(
        { JOBS_ROLE: role, MEDIA_ENABLED: 'false', DATABASE_URL_ADMIN: '' },
        strict,
        init,
      );
      await expect(subject.onApplicationBootstrap()).resolves.toBeUndefined();
      expect(subject.state).toBe('disabled');
      expect(init).not.toHaveBeenCalled();
      await expect(subject.trigger('media.sweep-pending')).rejects.toThrow(/not running/);
      await expect(subject.onModuleDestroy()).resolves.toBeUndefined();
    }
  });

  it('P2-A3: the strict worker starts again after a transient error, then exits after a permanent one', async () => {
    const refused = Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
    const init = vi
      .fn()
      .mockRejectedValueOnce(refused)
      .mockRejectedValueOnce(new FfmpegUnavailableError([{ source: 'PATH', problem: 'ENOENT' }]));
    const worker = service(
      { JOBS_ROLE: 'worker', JOBS_START_RETRY_DELAY_SECONDS: '1' },
      true,
      init,
    );
    await expect(worker.onApplicationBootstrap()).rejects.toBeInstanceOf(FfmpegUnavailableError);
    expect(init).toHaveBeenCalledTimes(2);
    expect(worker.state).toBe('failed');
  });

  it('P2-A3: in the API process it waits for a new start after a transient error (no blocked boot)', async () => {
    const refused = Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
    const api = service({ JOBS_ROLE: 'all' }, false, vi.fn().mockRejectedValue(refused));
    await expect(api.onApplicationBootstrap()).resolves.toBeUndefined();
    expect(api.state).toBe('starting');
    await api.onModuleDestroy();
  });

  it('refuses a manual trigger when it is not running', async () => {
    const subject = service({ JOBS_ROLE: 'api' }, false);
    await subject.onApplicationBootstrap();
    await expect(subject.trigger('media.purge-raw')).rejects.toThrow(/not running/);
  });
});

describe('MediaJobsService shutdown (R-A4)', () => {
  /** A pg-boss stub: a graceful stop waits for its deadline (an active job), then fails the active jobs. */
  function bossStub(calls: string[], activeJob: boolean) {
    return {
      stop: vi.fn(async (options: { graceful: boolean; timeout: number }) => {
        if (activeJob && options.graceful) {
          await new Promise((resolve) => setTimeout(resolve, options.timeout));
          calls.push('boss.failWip');
        }
        calls.push('boss.stopped');
      }),
    };
  }

  function running(processing: Partial<MediaProcessService>, boss: unknown) {
    const subject = service(
      { JOBS_ROLE: 'worker', JOBS_SHUTDOWN_TIMEOUT_SECONDS: '1' },
      true,
      vi.fn(),
      processing as MediaProcessService,
    );
    // The test replaces the started pg-boss instance: the stop sequence is the subject.
    Object.assign(subject as unknown as { boss: unknown }, { boss });
    return subject;
  }

  it('releases the claims of the active jobs before pg-boss fails them at the deadline', async () => {
    const calls: string[] = [];
    const releaseActive = vi.fn(async () => {
      calls.push('release');
      return { released: 1, failed: 0 };
    });
    const subject = running({ releaseActive }, bossStub(calls, true));
    await subject.onModuleDestroy();
    expect(calls).toEqual(['release', 'boss.failWip', 'boss.stopped']);
    expect(subject.state).toBe('stopped');
  });

  it('releases nothing when the jobs end before the deadline', async () => {
    const calls: string[] = [];
    const releaseActive = vi.fn(async () => ({ released: 0, failed: 0 }));
    const subject = running({ releaseActive }, bossStub(calls, false));
    await subject.onModuleDestroy();
    expect(releaseActive).not.toHaveBeenCalled();
    expect(calls).toEqual(['boss.stopped']);
  });

  it('continues the stop when the release throws (log and metric)', async () => {
    const calls: string[] = [];
    const releaseActive = vi.fn(async () => {
      throw new Error('pool closed');
    });
    const subject = running({ releaseActive }, bossStub(calls, true));
    await expect(subject.onModuleDestroy()).resolves.toBeUndefined();
    expect(releaseActive).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(['boss.failWip', 'boss.stopped']);
  });
});

describe('releaseDelayMs', () => {
  it('fires before the deadline and never below 0', () => {
    expect(releaseDelayMs(20_000)).toBe(18_000);
    expect(releaseDelayMs(1_000)).toBe(500);
    expect(releaseDelayMs(0)).toBe(0);
  });
});
