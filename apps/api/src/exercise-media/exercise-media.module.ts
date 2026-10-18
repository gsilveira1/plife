import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { MediaModule } from '../media/media.module';
import { ExerciseMediaController, TenantStorageController } from './exercise-media.controller';
import { ExerciseMediaReader } from './exercise-media.reader';
import { ExerciseMediaRepository } from './exercise-media.repository';
import { ExerciseMediaService } from './exercise-media.service';
import { TenantMediaScopes } from './media-owner-scope';
import { MediaProcessQueue, PgBossMediaProcessQueue } from './media-process.queue';

/**
 * Exercise media (patch 1, section 15.6): the trainer routes, the quota, and the RN38 read side for the
 * sheet routes. The admin module imports it for the platform media routes and gives its own scope.
 */
@Module({
  imports: [AuditModule, MediaModule],
  controllers: [ExerciseMediaController, TenantStorageController],
  providers: [
    ExerciseMediaRepository,
    ExerciseMediaReader,
    ExerciseMediaService,
    TenantMediaScopes,
    { provide: MediaProcessQueue, useClass: PgBossMediaProcessQueue },
  ],
  exports: [ExerciseMediaService, ExerciseMediaReader],
})
export class ExerciseMediaModule {}
