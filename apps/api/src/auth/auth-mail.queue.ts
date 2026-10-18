import { Injectable } from '@nestjs/common';
import { metrics } from '@opentelemetry/api';
import { Clock } from '../common/clock';
import { EventJobs, JobsUnavailableError } from '../jobs/event-jobs';
import { AUTH_MAIL_QUEUES, authMailJobKeys } from '../jobs/job-definitions';
import type { AuthMailJobData } from '../jobs/job-definitions';
import { errorSummary } from '../jobs/job-errors';
import { getLogger } from '../telemetry/logger';

/** Sends `auth.mail` (section 16.4). The handler is `AuthMailJobs`. */
export abstract class AuthMailQueue {
  /**
   * Sends one job with `authMailJobKeys(data, now)` as the job id and the singleton key. Returns true when
   * the call inserted the job, false when the same e-mail was sent in this 15-minute window.
   */
  abstract enqueue(data: AuthMailJobData): Promise<boolean>;
}

/** The pg-boss adapter: the client of the job runner of the API process, through `EventJobs`. */
@Injectable()
export class EventJobsAuthMailQueue extends AuthMailQueue {
  constructor(
    private readonly eventJobs: EventJobs,
    private readonly clock: Clock,
  ) {
    super();
  }

  enqueue(data: AuthMailJobData): Promise<boolean> {
    // The payload holds ids only (section 8.1): no address, no token, no name in pgboss.job.
    const payload: AuthMailJobData = { kind: data.kind, subjectId: data.subjectId };
    return this.eventJobs.send(
      AUTH_MAIL_QUEUES.queue,
      payload,
      authMailJobKeys(payload, this.clock.now()),
    );
  }
}

const meter = metrics.getMeter('personallife-api');
const enqueueFailures = meter.createCounter('personallife.auth.mail_enqueue_failures', {
  description: 'Auth e-mails that the API could not queue (the HTTP answer is still 202)',
});

/**
 * Queues an auth e-mail without an error for the caller (graceful degradation, section 16.4): the routes
 * answer 202 also when the job runner is off or the send fails. A failure writes an error log (the kind,
 * the id, and the error name and codes, never an address) and increments
 * `personallife.auth.mail_enqueue_failures`.
 */
@Injectable()
export class AuthMailSender {
  private readonly logger = getLogger('auth');

  constructor(private readonly queue: AuthMailQueue) {}

  async send(data: AuthMailJobData): Promise<void> {
    try {
      const inserted = await this.queue.enqueue(data);
      if (!inserted) {
        this.logger.info(
          { kind: data.kind, subjectId: data.subjectId },
          'auth e-mail skipped: the same e-mail was sent in this window',
        );
      }
    } catch (error) {
      const reason = error instanceof JobsUnavailableError ? 'jobs_unavailable' : 'send_failed';
      enqueueFailures.add(1, { 'mail.kind': data.kind, reason });
      this.logger.error(
        { kind: data.kind, subjectId: data.subjectId, reason, ...errorSummary(error) },
        'auth e-mail could not be queued',
      );
    }
  }
}
