import { describe, expect, it, vi } from 'vitest';
import { Clock } from '../common/clock';
import { loadConfig } from '../config/app-config';
import { FfmpegUnavailableError } from '../media/processing/ffmpeg-binary';
import type { MediaPipeline } from '../media/processing/media-pipeline';
import type { MediaProcessService } from '../media/processing/media-process.service';
import type { MediaSweepsService } from '../media/processing/media-sweeps.service';
import type { JobMetrics } from './job-runner';
import { MediaJobsService } from './media-jobs.service';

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

function service(env: Record<string, string>, strict: boolean, init = vi.fn()) {
  const pipeline = { init } as unknown as MediaPipeline;
  return new MediaJobsService(
    loadConfig({ ...BASE, ...env }),
    new Clock(),
    pipeline,
    {} as MediaProcessService,
    {} as MediaSweepsService,
    METRICS,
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

  it('refuses a manual trigger when it is not running', async () => {
    const subject = service({ JOBS_ROLE: 'api' }, false);
    await subject.onApplicationBootstrap();
    await expect(subject.trigger('media.purge-raw')).rejects.toThrow(/not running/);
  });
});
