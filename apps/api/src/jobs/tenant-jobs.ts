import { Inject, Injectable } from '@nestjs/common';
import { AnamnesisExpiryService } from '../anamnesis/anamnesis-expiry.service';
import { ClientsService, DEFAULT_RETENTION_DAYS } from '../clients/clients.service';
import { PendingRegistrationsRepository } from '../auth/pending-registrations.repository';
import { IdempotencyPurgeService } from '../common/idempotency/idempotency-purge.service';
import { NoticeRetentionService } from '../notices/notice-retention.service';
import { APP_CONFIG } from '../config/app-config';
import type { AppConfig } from '../config/app-config';
import { PrismaService } from '../tenancy/prisma.service';
import type { JobTarget, ScheduledJobType } from './job-definitions';
import { PartialJobFailureError, classifyError, errorSummary } from './job-errors';
import { getLogger } from '../telemetry/logger';

/** The work of one job type: the targets of the fan-out, and the work for one target. */
export interface TenantJobHandler {
  listTargets(): Promise<JobTarget[]>;
  run(target: JobTarget, now: Date): Promise<Record<string, number>>;
}

const TENANT_PAGE = 1000;
const DAY_MS = 24 * 3600 * 1000;

/**
 * The tenant work of the scheduled jobs. Each `run` is idempotent: the services skip the rows that the
 * previous run changed. The services own the business rules; this class only calls them.
 */
@Injectable()
export class TenantJobs {
  private readonly logger = getLogger('jobs');
  private readonly handlers: Record<ScheduledJobType, TenantJobHandler>;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly prisma: PrismaService,
    private readonly anamnesisExpiry: AnamnesisExpiryService,
    private readonly clients: ClientsService,
    private readonly idempotencyPurge: IdempotencyPurgeService,
    private readonly pendingRegistrations: PendingRegistrationsRepository,
    private readonly noticeRetention: NoticeRetentionService,
  ) {
    const tenants = (): Promise<JobTarget[]> => this.listTenantIds();
    this.handlers = {
      'anamnesis.expire': {
        listTargets: tenants,
        run: async (target, now) => ({
          expired: await this.anamnesisExpiry.expirePending(requireTenant(target), now),
        }),
      },
      'clients.anonymize': {
        listTargets: tenants,
        run: (target, now) => this.anonymizeTenant(requireTenant(target), now),
      },
      'idempotency.purge': {
        // `null` is the platform rows (no tenant).
        listTargets: async () => [null, ...(await this.listTenantIds())],
        run: async (target, now) => ({
          purged: await this.idempotencyPurge.purgeExpired(target, now),
        }),
      },
      // Patch 2 (S8): `pending_registrations` is a platform table, so the only target is `null`.
      'registrations.purge': {
        listTargets: async () => [null],
        run: async (target, now) => {
          if (target !== null) throw new Error('registrations.purge has only the platform target');
          return { purged: await this.pendingRegistrations.purgeExpired(now) };
        },
      },
      // Notices plan, steps 3 and 6: `notices` and `notice_mail_log` are strict RLS tables, so each child job
      // purges one tenant.
      'notices.purge': {
        listTargets: tenants,
        run: async (target, now) => {
          const tenantId = requireTenant(target);
          return {
            purged: await this.noticeRetention.purgeExpired(tenantId, now),
            mailLogPurged: await this.noticeRetention.purgeMailLog(tenantId, now),
          };
        },
      },
    };
  }

  handler(type: ScheduledJobType): TenantJobHandler {
    return this.handlers[type];
  }

  /** All tenant ids, read in pages by id. `tenants` is a platform table, so the base client reads it. */
  async listTenantIds(): Promise<string[]> {
    const ids: string[] = [];
    let cursor: string | undefined;
    for (;;) {
      const page = await this.prisma.base.tenant.findMany({
        select: { id: true },
        orderBy: { id: 'asc' },
        take: TENANT_PAGE,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      ids.push(...page.map((row) => row.id));
      if (page.length < TENANT_PAGE) return ids;
      cursor = page[page.length - 1]!.id;
    }
  }

  /**
   * Anonymizes the clients of one tenant that were deleted before the retention window. A transient error
   * stops the run (pg-boss retries it; the clients that are done are skipped). A permanent error of one
   * client does not stop the other clients; the run then fails as a partial failure.
   */
  private async anonymizeTenant(tenantId: string, now: Date): Promise<Record<string, number>> {
    const retentionDays = this.config.CLIENT_RETENTION_DAYS ?? DEFAULT_RETENTION_DAYS;
    const cutoff = new Date(now.getTime() - retentionDays * DAY_MS);
    const candidates = await this.prisma.forTenant(tenantId).client.findMany({
      where: { deletedAt: { lte: cutoff }, anonymizedAt: null },
      select: { id: true },
    });
    let anonymized = 0;
    let failed = 0;
    for (const candidate of candidates) {
      try {
        if (await this.clients.anonymizeClient(tenantId, candidate.id)) anonymized += 1;
      } catch (error) {
        if (classifyError(error) === 'transient') throw error;
        failed += 1;
        // The ids are not personal data. The message is not logged (RC05).
        this.logger.error(
          { tenantId, clientId: candidate.id, ...errorSummary(error) },
          'client anonymization failed',
        );
      }
    }
    if (failed > 0) throw new PartialJobFailureError(failed, candidates.length);
    return { candidates: candidates.length, anonymized };
  }
}

function requireTenant(target: JobTarget): string {
  if (target === null) throw new Error('This job type needs a tenant id');
  return target;
}
