import { Module } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import { PlatformPrisma } from '../../admin/platform-prisma';
import { MEDIA_WORKER_STRICT, MediaJobsService } from '../../jobs/media-jobs.service';
import { jobMetricsProvider } from '../../jobs/job-runner';
import { MediaModule } from '../media.module';
import { MediaPipeline } from './media-pipeline';
import { MediaProcessService } from './media-process.service';
import { MediaDatabases, MediaRowStore } from './media-row-store';
import { MediaShaLocks } from './media-sha-locks';
import { MediaSweepsService } from './media-sweeps.service';
import { MEDIA_METRICS, OtelMediaMetrics } from './media-telemetry';

/**
 * Patch 1: the media worker (`media.process` and the media sweeps). `ConfigModule`, `TenancyModule`, and
 * `CommonModule` are global. `PlatformPrisma` is the only door to the admin connection (platform items and
 * the sweeps of all tenants); this module provides its own instance.
 * - API process with `JOBS_ROLE=all` (local development): `app.module.ts` imports `MediaWorkerModule`.
 *   A start problem leaves the API up without the media jobs.
 * - Worker process (`dist/worker.js`): `MediaWorkerModule.forWorker()`. A start problem stops the process.
 */
@Module({
  imports: [MediaModule],
  providers: [
    PlatformPrisma,
    MediaDatabases,
    MediaRowStore,
    MediaShaLocks,
    MediaPipeline,
    MediaProcessService,
    MediaSweepsService,
    MediaJobsService,
    jobMetricsProvider,
    { provide: MEDIA_METRICS, useClass: OtelMediaMetrics },
  ],
  exports: [MediaJobsService, MediaProcessService, MediaSweepsService, MediaPipeline],
})
export class MediaWorkerModule {
  static forWorker(): DynamicModule {
    return {
      module: MediaWorkerModule,
      providers: [{ provide: MEDIA_WORKER_STRICT, useValue: true }],
    };
  }
}
