import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { metrics } from '@opentelemetry/api';
import type {
  AdminJobActionResponse,
  AdminJobDetail,
  AdminJobPage,
  AdminJobState,
  AdminJobsOverview,
  ListAdminJobsQuery,
  RunPrimaryJobRequest,
  RunPrimaryJobResponse,
} from '@personallife/contracts';
import { AuditService } from '../audit/audit.service';
import type { UserPrincipal } from '../authz/principal';
import { Clock } from '../common/clock';
import { ConflictError, DomainError, NotFoundError } from '../common/errors/domain-error';
import { APP_CONFIG } from '../config/app-config';
import type { AppConfig } from '../config/app-config';
import { isJobType, queueNames } from '../jobs/job-definitions';
import { errorSummary } from '../jobs/job-errors';
import { JobsService } from '../jobs/jobs.service';
import { getLogger } from '../telemetry/logger';
import { queueCatalog } from './admin-jobs-catalog';
import type { CatalogQueue } from './admin-jobs-catalog';
import { AdminJobsBoss } from './admin-jobs-boss';
import type { AdminJobCommands } from './admin-jobs-boss';
import { safePayload } from './admin-jobs-payload';
import { AdminJobsStore, EMPTY_COUNTS, toAdminJob } from './admin-jobs-store';
import { PlatformPrisma } from './platform-prisma';

export type AdminJobAction = 'retry' | 'cancel' | 'run';

/**
 * The states that allow an action.
 * - retry: only `failed`. pg-boss `retry` changes only a failed job. A `cancelled` job is not retried
 *   (decision of the slice): a cancel is a deliberate decision of an operator, and "run now" or the next cron
 *   sends the work again with the idempotent jobs.
 * - cancel: `created` or `retry` (a job that waits). Not `active` (wave C decision): pg-boss `cancel`
 *   changes only the row, and the handler does not stop (no handler reads a cancel signal), so an
 *   `auth.mail` e-mail still goes out. The operator waits for the end of an active job, or for its expiry.
 */
export const ACTION_STATES: Record<'retry' | 'cancel', readonly AdminJobState[]> = {
  retry: ['failed'],
  cancel: ['created', 'retry'],
};

const AUDIT_ACTION: Record<AdminJobAction, string> = {
  retry: 'admin.jobs.retry',
  cancel: 'admin.jobs.cancel',
  run: 'admin.jobs.run',
};

const actionFailures = metrics
  .getMeter('personallife-api')
  .createCounter('personallife.admin.jobs.action_failures', {
    description: 'Actions of the jobs panel (retry, cancel, run now) that did not complete',
  });

type FailureOutcome = 'disabled' | 'not_found' | 'conflict' | 'error';

/** The outcome label of the metric for an error of an action. */
export function failureOutcome(error: unknown): FailureOutcome {
  if (!(error instanceof DomainError)) return 'error';
  if (error.code === 'JOBS_DISABLED') return 'disabled';
  if (error.code === 'NOT_FOUND') return 'not_found';
  if (error.code === 'JOB_STATE_CONFLICT') return 'conflict';
  return 'error';
}

function jobsDisabled(): DomainError {
  return new DomainError('JOBS_DISABLED', 503, 'The job runner is disabled (JOBS_ENABLED=false)');
}

function stateConflict(action: string, state: AdminJobState): ConflictError {
  if (action === 'cancel' && state === 'active') {
    return new ConflictError(
      'An active job does not allow a cancel: its handler does not stop. Wait for the end of the job',
      'JOB_STATE_CONFLICT',
    );
  }
  return new ConflictError(
    `A job in the state "${state}" does not allow the action "${action}"`,
    'JOB_STATE_CONFLICT',
  );
}

/**
 * The pg-boss panel of the admin console (section 16.3, RN48). Reads come from the pg-boss tables
 * (`AdminJobsStore`). Actions go through the producer-only pg-boss client (`AdminJobsBoss`). Each action
 * writes its audit row in a transaction of the admin connection that commits only after pg-boss accepted
 * the action. Thus a refused or failed action leaves no audit row.
 */
@Injectable()
export class AdminJobsService {
  private readonly logger = getLogger('admin.jobs');
  private readonly catalog: CatalogQueue[];
  private readonly byName: Map<string, CatalogQueue>;

  constructor(
    @Inject(APP_CONFIG) config: AppConfig,
    private readonly store: AdminJobsStore,
    private readonly boss: AdminJobsBoss,
    private readonly jobs: JobsService,
    private readonly platform: PlatformPrisma,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {
    this.catalog = queueCatalog(config);
    this.byName = new Map(this.catalog.map((queue) => [queue.name, queue]));
  }

  /** Every queue of the API with its counts. Two queries in total (the schema check and the counts). */
  async overview(): Promise<AdminJobsOverview> {
    const stats = await this.store.stats(this.catalog.map((queue) => queue.name));
    return {
      queues: this.catalog.map((queue) => {
        const row = stats.get(queue.name);
        return {
          name: queue.name,
          kind: queue.kind,
          jobType: queue.jobType,
          counts: row?.counts ?? { ...EMPTY_COUNTS },
          cron: queue.cron,
          lastCompletedAt: row?.lastCompletedAt?.toISOString() ?? null,
          lastFailedAt: row?.lastFailedAt?.toISOString() ?? null,
        };
      }),
      runnerState: this.jobs.state,
      generatedAt: this.clock.now().toISOString(),
    };
  }

  /** The jobs of the API queues, newest first. An unknown `queue` filter gives 404. */
  async list(query: ListAdminJobsQuery): Promise<AdminJobPage> {
    const queues = query.queue ? [this.requireQueue(query.queue).name] : [...this.byName.keys()];
    const page = await this.store.list(queues, query, this.clock.now());
    return { items: page.items.map(toAdminJob), nextCursor: page.nextCursor };
  }

  /** One job with `data` and `output` after the redaction and the size limit (RN48). */
  async detail(queue: string, id: string): Promise<AdminJobDetail> {
    this.requireQueue(queue);
    const row = await this.store.find(queue, id);
    if (!row) throw new NotFoundError('Job not found');
    const data = safePayload(row.data);
    const output = safePayload(row.output);
    return {
      ...toAdminJob(row),
      data: data.value,
      output: output.value,
      redacted: data.redacted || output.redacted,
      truncated: data.truncated || output.truncated,
    };
  }

  retry(
    admin: UserPrincipal,
    queue: string,
    id: string,
    reason: string,
  ): Promise<AdminJobActionResponse> {
    return this.act('retry', admin, queue, id, reason, (commands) => commands.retry(queue, id));
  }

  cancel(
    admin: UserPrincipal,
    queue: string,
    id: string,
    reason: string,
  ): Promise<AdminJobActionResponse> {
    return this.act('cancel', admin, queue, id, reason, (commands) => commands.cancel(queue, id));
  }

  /**
   * Sends the primary job of a scheduled type now, with the optional `window`. pg-boss inserts nothing
   * when a primary job of the type is queued or active (policy `exclusive`); then `jobId` is null.
   */
  async run(admin: UserPrincipal, input: RunPrimaryJobRequest): Promise<RunPrimaryJobResponse> {
    return this.observe('run', async () => {
      if (!isJobType(input.jobType)) throw new NotFoundError('Unknown job type');
      if (!this.boss.enabled) throw jobsDisabled();
      const queue = queueNames(input.jobType).primary;
      const commands = await this.boss.commands();
      if (!(await commands.queueExists(queue))) {
        throw new NotFoundError('The queue does not exist yet: its job runner has not started');
      }
      const jobId = randomUUID();
      const window = input.window ?? 'current';
      const { audit, inserted } = await this.platform.db.$transaction(async (tx) => {
        const row = await this.audit.record(
          {
            tenantId: null,
            actorType: 'USER',
            actorId: admin.userId,
            action: AUDIT_ACTION.run,
            targetId: jobId,
            reason: `${input.jobType} (window: ${window}): ${input.reason}`,
          },
          tx,
        );
        const sent = await commands.sendPrimary(
          queue,
          input.window ? { window: input.window } : {},
          jobId,
        );
        return { audit: row, inserted: sent };
      });
      this.logger.info(
        { action: 'run', queue, jobId: inserted, auditId: audit.id, window },
        'jobs panel action done',
      );
      return { jobId: inserted, queue, auditId: audit.id };
    });
  }

  private async act(
    action: 'retry' | 'cancel',
    admin: UserPrincipal,
    queue: string,
    id: string,
    reason: string,
    command: (commands: AdminJobCommands) => Promise<number>,
  ): Promise<AdminJobActionResponse> {
    return this.observe(action, async () => {
      this.requireQueue(queue);
      if (!this.boss.enabled) throw jobsDisabled();
      const before = await this.store.find(queue, id);
      if (!before) throw new NotFoundError('Job not found');
      if (!ACTION_STATES[action].includes(before.state)) throw stateConflict(action, before.state);
      const commands = await this.boss.commands();
      const audit = await this.platform.db.$transaction(async (tx) => {
        const row = await this.audit.record(
          {
            tenantId: null,
            actorType: 'USER',
            actorId: admin.userId,
            action: AUDIT_ACTION[action],
            targetId: id,
            reason: `${queue} (${before.state}): ${reason}`,
          },
          tx,
        );
        // The state changed after the read (a worker took the job, for example): roll back the audit row.
        if ((await command(commands)) === 0) throw stateConflict(action, before.state);
        return row;
      });
      const after = await this.store.find(queue, id);
      // pg-boss accepted the action and the audit row exists, so a 404 here would be wrong: this is a 500.
      if (!after) throw new Error(`The job ${id} of ${queue} is gone after the action ${action}`);
      this.logger.info(
        { action, queue, jobId: id, from: before.state, to: after.state, auditId: audit.id },
        'jobs panel action done',
      );
      return { job: toAdminJob(after), auditId: audit.id };
    });
  }

  /** Counts and logs each failure of an action, then gives the error to the caller (no silent failure). */
  private async observe<T>(action: AdminJobAction, work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      const outcome = failureOutcome(error);
      actionFailures.add(1, { 'jobs.action': action, 'jobs.outcome': outcome });
      // RC05: a database message can contain personal data, so the log keeps the class and the codes.
      const details = { action, outcome, ...errorSummary(error) };
      if (outcome === 'error') this.logger.error(details, 'jobs panel action failed');
      else this.logger.warn(details, 'jobs panel action refused');
      throw error;
    }
  }

  private requireQueue(name: string): CatalogQueue {
    const queue = this.byName.get(name);
    if (!queue) throw new NotFoundError('Unknown queue');
    return queue;
  }
}
