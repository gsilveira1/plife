import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { AuthModule } from '../auth/auth.module';
import { CryptoModule } from '../crypto/crypto.module';
import { ExerciseMediaModule } from '../exercise-media/exercise-media.module';
import { JobsModule } from '../jobs/jobs.module';
import {
  AdminAuditController,
  AdminConfigController,
  AdminExerciseLibraryController,
  AdminTemplateController,
  AdminTenantsController,
  AdminUsersController,
} from './admin.controller';
import { AdminJobsBoss } from './admin-jobs-boss';
import { AdminJobsController } from './admin-jobs.controller';
import { AdminJobsService } from './admin-jobs.service';
import { AdminJobsStore } from './admin-jobs-store';
import { AuditQueryService } from './audit-query.service';
import { ConfigService } from './config.service';
import { AdminExerciseLibraryMediaController } from './exercise-library-media.controller';
import { ExerciseLibraryService } from './exercise-library.service';
import { ImpersonationAuditInterceptor } from './impersonation-audit.interceptor';
import { PlatformMediaScopes } from './platform-media-scopes';
import { PlatformPrisma } from './platform-prisma';
import { PlatformUsersService } from './platform-users.service';
import { TemplateService } from './template.service';
import { TenantsService } from './tenants.service';

/** Console admin (section 7.1). The only module that reaches the BYPASSRLS connection, through `PlatformPrisma`. */
@Module({
  // Patch 2 (section 16.3): `JobsModule` gives the state of the job runner to the jobs panel.
  imports: [AuthModule, CryptoModule, ExerciseMediaModule, JobsModule],
  controllers: [
    AdminTenantsController,
    AdminUsersController,
    AdminConfigController,
    AdminExerciseLibraryController,
    AdminExerciseLibraryMediaController,
    AdminTemplateController,
    AdminAuditController,
    AdminJobsController,
  ],
  providers: [
    PlatformPrisma,
    PlatformMediaScopes,
    TenantsService,
    PlatformUsersService,
    ConfigService,
    ExerciseLibraryService,
    TemplateService,
    AuditQueryService,
    AdminJobsStore,
    AdminJobsBoss,
    AdminJobsService,
    { provide: APP_INTERCEPTOR, useClass: ImpersonationAuditInterceptor },
  ],
})
export class AdminModule {}
