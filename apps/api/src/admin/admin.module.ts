import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { AuthModule } from '../auth/auth.module';
import { CryptoModule } from '../crypto/crypto.module';
import {
  AdminAuditController,
  AdminConfigController,
  AdminExerciseLibraryController,
  AdminTemplateController,
  AdminTenantsController,
  AdminUsersController,
} from './admin.controller';
import { AuditQueryService } from './audit-query.service';
import { ConfigService } from './config.service';
import { ExerciseLibraryService } from './exercise-library.service';
import { ImpersonationAuditInterceptor } from './impersonation-audit.interceptor';
import { PlatformPrisma } from './platform-prisma';
import { PlatformUsersService } from './platform-users.service';
import { TemplateService } from './template.service';
import { TenantsService } from './tenants.service';

/** Console admin (section 7.1). The only module that reaches the BYPASSRLS connection, through `PlatformPrisma`. */
@Module({
  imports: [AuthModule, CryptoModule],
  controllers: [
    AdminTenantsController,
    AdminUsersController,
    AdminConfigController,
    AdminExerciseLibraryController,
    AdminTemplateController,
    AdminAuditController,
  ],
  providers: [
    PlatformPrisma,
    TenantsService,
    PlatformUsersService,
    ConfigService,
    ExerciseLibraryService,
    TemplateService,
    AuditQueryService,
    { provide: APP_INTERCEPTOR, useClass: ImpersonationAuditInterceptor },
  ],
})
export class AdminModule {}
