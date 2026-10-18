import { Module } from '@nestjs/common';
import { CommonModule } from '../../common/common.module';
import { ConfigModule } from '../../config/config.module';
import { TenancyModule } from '../../tenancy/tenancy.module';
import { MediaWorkerModule } from './media-worker.module';

/**
 * The root module of the worker process (`dist/worker.js`, Fly process group `worker`). It loads only the
 * modules that the media jobs need: the configuration, the database clients, the clock, the storage port,
 * and the media worker. No HTTP server, no guards, no API routes.
 */
@Module({
  imports: [ConfigModule.forRoot(), TenancyModule, CommonModule, MediaWorkerModule.forWorker()],
})
export class WorkerAppModule {}
