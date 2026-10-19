import './load-env';
import 'reflect-metadata';
import { loadConfig } from './config/app-config';
import { countWorkerRuntimeError } from './jobs/worker-runtime-errors';
import { createShutdown } from './jobs/worker-shutdown';
import { createRootLogger, getLogger } from './telemetry/logger';
import { startTelemetry } from './telemetry/otel';

/**
 * Entry point of the media worker (patch 1, section 15.3): `node dist/worker.js`, the process group `worker`
 * of the Fly app. It boots a Nest application context (no HTTP server) that runs `media.process` and the
 * media sweeps. The role is always `worker`: a shared `JOBS_ROLE=api` of the app does not change it.
 * A start problem (no ffmpeg, no admin connection, no pg-boss schema) stops the process with exit code 1,
 * so the platform shows the failure and restarts the machine. With `MEDIA_ENABLED=false` (patch 2) the
 * process starts no job and creates no S3 client; it stays idle until the platform stops it.
 */
async function main(): Promise<void> {
  process.env['JOBS_ROLE'] = 'worker';
  process.env['OTEL_SERVICE_NAME'] ??= 'personallife-worker';
  const config = loadConfig();
  createRootLogger(config.LOG_LEVEL);
  const logger = getLogger('worker');
  const telemetry = await startTelemetry();
  const { NestFactory } = await import('@nestjs/core');
  const { WorkerAppModule } = await import('./media/processing/worker-app.module.js');
  const { PinoNestLogger } = await import('./telemetry/logger.js');
  // The context runs the lifecycle hooks: the media jobs start in `onApplicationBootstrap`, and a start
  // error of the strict worker rejects here.
  const app = await NestFactory.createApplicationContext(WorkerAppModule, {
    logger: new PinoNestLogger(),
    abortOnError: false,
  });
  // Patch 2: with MEDIA_ENABLED=false the process stays up without jobs (`MediaJobsService` logs it).
  logger.info(
    { env: config.NODE_ENV, role: config.JOBS_ROLE, mediaEnabled: config.MEDIA_ENABLED },
    'media worker started',
  );

  // `close()` runs `onModuleDestroy`: pg-boss drains the active jobs (the media jobs release the claims
  // of the jobs that still run before the deadline), then Prisma disconnects. A failure is logged and
  // counted, and the exit code is 1.
  const shutdown = createShutdown({
    close: () => app.close(),
    flushTelemetry: async () => {
      await telemetry?.shutdown();
    },
    exit: (code) => process.exit(code),
    countError: countWorkerRuntimeError,
    logger,
  });
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
  process.once('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((error: unknown) => {
  getLogger('worker').fatal({ err: error }, 'media worker failed to start');
  process.exit(1);
});
