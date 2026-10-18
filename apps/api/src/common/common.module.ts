import { Global, Module } from '@nestjs/common';
import { APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { ZodValidationPipe } from 'nestjs-zod';
import { Clock } from './clock';
import { HealthController } from './health/health.controller';
import { RunnerHealth } from './health/runner-health';
import { IdempotencyInterceptor } from './idempotency/idempotency.interceptor';
import { IdempotencyModule } from './idempotency/idempotency.module';
import { PlatformConfigService } from './platform-config.service';

@Global()
@Module({
  imports: [IdempotencyModule],
  controllers: [HealthController],
  providers: [
    Clock,
    PlatformConfigService,
    RunnerHealth,
    { provide: APP_PIPE, useClass: ZodValidationPipe },
    { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor },
  ],
  exports: [Clock, IdempotencyModule, PlatformConfigService, RunnerHealth],
})
export class CommonModule {}
