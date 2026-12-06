import { Module } from '@nestjs/common';
import type { MiddlewareConsumer, NestModule } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import type { NextFunction, Request, Response } from 'express';
import { AdminModule } from './admin/admin.module';
import { AnamnesisModule } from './anamnesis/anamnesis.module';
import { AssessmentsModule } from './assessments/assessments.module';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { AuthzModule } from './authz/authz.module';
import { ClientsModule } from './clients/clients.module';
import { PoliciesModule } from './authz/policies.module';
import { CommonModule } from './common/common.module';
import { APP_CONFIG } from './config/app-config';
import type { AppConfig } from './config/app-config';
import { ConfigModule } from './config/config.module';
import { CryptoModule } from './crypto/crypto.module';
import { ExerciseMediaModule } from './exercise-media/exercise-media.module';
import { ExercisesModule } from './exercises/exercises.module';
import { MagicLinksModule } from './magic-links/magic-links.module';
import { MediaWorkerModule } from './media/processing/media-worker.module';
import { NoticesModule } from './notices/notices.module';
import { PlatformPlansModule } from './platform-plans/platform-plans.module';
import { ServicePlansModule } from './service-plans/service-plans.module';
import { TelemetryModule } from './telemetry/telemetry.module';
import { TenancyModule } from './tenancy/tenancy.module';
import { TenantContext } from './tenancy/tenant-context';
import { UsersModule } from './users/users.module';
import { TrainingLogsModule } from './training-logs/training-logs.module';
import { ClientDataModule } from './client-data/client-data.module';
import { JobsModule } from './jobs/jobs.module';
import { WorkoutSheetsModule } from './workout-sheets/workout-sheets.module';
import { BotCenterModule } from './botcenter/botcenter.module';

/**
 * Root module. The order of the global guards matters: the throttler runs before any database work,
 * then the `PermissionsGuard` (default deny). Wave 2 modules are added here by the orchestrator.
 * The plain Express middlewares (request id, link headers, JSON only, body limits) are in `bootstrap.ts`.
 */
@Module({
  imports: [
    ConfigModule.forRoot(),
    ThrottlerModule.forRootAsync({
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => ({
        throttlers: [{ name: 'default', ttl: 60_000, limit: config.THROTTLE_DEFAULT_LIMIT }],
      }),
    }),
    TelemetryModule,
    CryptoModule,
    TenancyModule,
    AuditModule,
    CommonModule,
    PoliciesModule,
    AuthModule,
    MagicLinksModule,
    AuthzModule,
    UsersModule,
    ClientsModule,
    AdminModule,
    AnamnesisModule,
    AssessmentsModule,
    ExercisesModule,
    ExerciseMediaModule,
    WorkoutSheetsModule,
    TrainingLogsModule,
    PlatformPlansModule,
    ServicePlansModule,
    // Notices plan, step 2: the in-app notices of the tenant users.
    NoticesModule,
    ClientDataModule,
    JobsModule,
    // Patch 1: runs the media jobs only when JOBS_ROLE is `worker` or `all` (local development).
    MediaWorkerModule,
    BotCenterModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule implements NestModule {
  constructor(private readonly context: TenantContext) {}

  configure(consumer: MiddlewareConsumer): void {
    const openContext = (_request: Request, _response: Response, next: NextFunction): void => {
      this.context.run({ tenantId: null, userId: null }, () => next());
    };
    consumer.apply(openContext).forRoutes('{*path}');
  }
}
