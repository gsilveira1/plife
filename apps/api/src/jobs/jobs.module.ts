import { Module } from '@nestjs/common';
import { AnamnesisModule } from '../anamnesis/anamnesis.module';
import { ClientsModule } from '../clients/clients.module';
import { IdempotencyPurgeService } from '../common/idempotency/idempotency-purge.service';
import { JobsService, jobMetricsProvider } from './jobs.service';
import { TenantJobs } from './tenant-jobs';

/**
 * Scheduled jobs with pg-boss in the API process (finding A6): `anamnesis.expire`, `clients.anonymize`,
 * and `idempotency.purge`. `ConfigModule`, `TenancyModule`, and `CommonModule` are global.
 * If a global module exports `IdempotencyPurgeService` later, remove it from `providers`.
 */
@Module({
  imports: [AnamnesisModule, ClientsModule],
  providers: [JobsService, TenantJobs, IdempotencyPurgeService, jobMetricsProvider],
  exports: [JobsService],
})
export class JobsModule {}
