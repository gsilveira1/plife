import { Injectable } from '@nestjs/common';
import type { NoticeType } from '@personallife/contracts';
import { metrics } from '@opentelemetry/api';
import { EventJobs, JobsUnavailableError } from '../jobs/event-jobs';
import { NOTICES_MAIL_QUEUES } from '../jobs/job-definitions';
import { errorSummary } from '../jobs/job-errors';
import { getLogger } from '../telemetry/logger';
import {
  NOTICE_MAIL_DELAY_SECONDS,
  noticeMailJobKeys,
  sendsNoticeEmail,
} from './notice-mail.rules';
import type { NoticeMailJobData } from './notice-mail.rules';

/** The result of `raise` for one recipient (the same shape as `RaisedNotice`). */
interface Raised {
  noticeId: string;
  userId: string;
  created: boolean;
}

/** Sends `notices.mail`. The handler is `NoticeMailJobs`. */
export abstract class NoticeMailQueue {
  /** Returns true when the call inserted the job, false when the notice already has a job. */
  abstract enqueue(data: NoticeMailJobData): Promise<boolean>;
}

/** The pg-boss adapter: the client of the job runner of the API process, through `EventJobs`. */
@Injectable()
export class EventJobsNoticeMailQueue extends NoticeMailQueue {
  constructor(private readonly eventJobs: EventJobs) {
    super();
  }

  enqueue(data: NoticeMailJobData): Promise<boolean> {
    // The payload holds ids only (RC05): no address, no name, and no number in pgboss.job.
    const payload: NoticeMailJobData = {
      tenantId: data.tenantId,
      noticeId: data.noticeId,
      userId: data.userId,
      type: data.type,
    };
    return this.eventJobs.send(NOTICES_MAIL_QUEUES.queue, payload, {
      ...noticeMailJobKeys(data.noticeId),
      startAfter: NOTICE_MAIL_DELAY_SECONDS,
    });
  }
}

const meter = metrics.getMeter('personallife-api');
const enqueueFailures = meter.createCounter('personallife.notices.mail_enqueue_failures', {
  description: 'Urgent notice e-mails that the API could not queue (the notice is still created)',
});

/**
 * Queues the urgent e-mail of the new notices (notices plan, step 6).
 * Transaction decision: `raise` runs in the transaction of the caller, and pg-boss uses its own connection,
 * as `auth.mail` does. Thus the job can exist for a notice that a rollback removed. This is safe: the job
 * reads the notice and sends nothing when the notice is not there. The job starts 5 minutes later, long
 * after the commit. A failed enqueue does not stop the domain change (graceful degradation): it writes an
 * error log and increments `personallife.notices.mail_enqueue_failures`. That notice gets no e-mail.
 */
@Injectable()
export class NoticeMailSender {
  private readonly logger = getLogger('notices');

  constructor(private readonly queue: NoticeMailQueue) {}

  async afterRaise(tenantId: string, type: NoticeType, raised: Raised[]): Promise<void> {
    if (!sendsNoticeEmail(type)) return;
    for (const notice of raised) {
      // A new occurrence of an open notice sends no e-mail: only a new row does.
      if (!notice.created) continue;
      await this.enqueue({ tenantId, noticeId: notice.noticeId, userId: notice.userId, type });
    }
  }

  private async enqueue(data: NoticeMailJobData): Promise<void> {
    try {
      await this.queue.enqueue(data);
    } catch (error) {
      const reason = error instanceof JobsUnavailableError ? 'jobs_unavailable' : 'send_failed';
      enqueueFailures.add(1, { 'notice.type': data.type, reason });
      this.logger.error(
        {
          tenantId: data.tenantId,
          noticeId: data.noticeId,
          type: data.type,
          reason,
          ...errorSummary(error),
        },
        'notice e-mail could not be queued',
      );
    }
  }
}
