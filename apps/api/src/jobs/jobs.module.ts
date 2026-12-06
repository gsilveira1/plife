import { Module } from '@nestjs/common';
import { AnamnesisModule } from '../anamnesis/anamnesis.module';
import { PendingRegistrationsRepository } from '../auth/pending-registrations.repository';
import { ClientsModule } from '../clients/clients.module';
import { NoticesModule } from '../notices/notices.module';
import { EventJobsModule } from './event-jobs';
import { JobsService, jobMetricsProvider } from './jobs.service';
import { TenantJobs } from './tenant-jobs';

/**
 * Scheduled jobs with pg-boss in the API process (finding A6): `anamnesis.expire`, `clients.anonymize`,
 * `idempotency.purge`, (patch 2) `registrations.purge`, and (notices plan, step 3) `notices.purge`. It also runs the event jobs of `EventJobs`
 * (patch 2: `auth.mail`). `ConfigModule`, `TenancyModule`, and `CommonModule` are global.
 */
@Module({
  imports: [AnamnesisModule, ClientsModule, EventJobsModule, NoticesModule],
  providers: [JobsService, TenantJobs, PendingRegistrationsRepository, jobMetricsProvider],
  exports: [JobsService],
})
export class JobsModule {}
