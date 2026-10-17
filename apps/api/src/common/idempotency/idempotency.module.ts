import { Module } from '@nestjs/common';
import { IdempotencyPurgeService } from './idempotency-purge.service';

/**
 * Idempotency store maintenance (S3/A7). `CommonModule` (global) imports and re-exports this module,
 * so the job runner can inject `IdempotencyPurgeService` without a new import in `app.module.ts`.
 * The interceptor itself is registered as `APP_INTERCEPTOR` in `CommonModule`.
 */
@Module({
  providers: [IdempotencyPurgeService],
  exports: [IdempotencyPurgeService],
})
export class IdempotencyModule {}
