import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';
import { MAIL_PORT } from '../auth/mail.port';
import type { MailPort } from '../auth/mail.port';
import type { MailTemplate } from '../auth/mail-templates';
import type { RetryPolicy } from '../jobs/boss';
import { Clock } from '../common/clock';
import { APP_CONFIG } from '../config/app-config';
import type { AppConfig } from '../config/app-config';
import { EventJobs } from '../jobs/event-jobs';
import { NOTICES_MAIL_JOB, NOTICES_MAIL_QUEUES } from '../jobs/job-definitions';
import { PrismaService } from '../tenancy/prisma.service';
import type { TenantTx } from '../tenancy/prisma.service';
import { getLogger } from '../telemetry/logger';
import { NOTICE_MAIL_WINDOW_MS, parseNoticeMailData } from './notice-mail.rules';
import type { EmailNoticeType, NoticeMailJobData } from './notice-mail.rules';

/** The time that a `notices.mail` job can stay active: the SMTP time-outs are 10 s for each step. */
export const NOTICE_MAIL_EXPIRE_SECONDS = 5 * 60;

/**
 * The retry limits of `notices.mail`, separate from `auth.mail`. The runner retries only a transient SMTP
 * error (`TransientJobError`), with a backoff from 60 s. After the limit the job goes to `notices.mail.dlq`.
 */
export const NOTICE_MAIL_RETRY: RetryPolicy = { retryLimit: 5, retryDelaySeconds: 60 };

/** The template and the PWA path of the button, for each e-mail type. */
const CONTENT: Record<EmailNoticeType, { template: MailTemplate; path: string }> = {
  OWN_NUMBER_DOWN: { template: 'notice-own-number-down', path: '/app/account/whatsapp' },
  QUOTA_100: { template: 'notice-quota-100', path: '/app/account/plans' },
};

/** The PWA page with the switch "Avisos urgentes por e-mail". */
const ACCOUNT_PATH = '/app/account';

/** The payload of a job is not valid. A retry cannot help: the job goes to the dead-letter queue at once. */
export class InvalidNoticeMailPayloadError extends Error {
  override readonly name = 'InvalidNoticeMailPayloadError';
  constructor() {
    super('The payload of notices.mail is not valid');
  }
}

/** Why the job sent no e-mail. */
type SkipReason = 'gone' | 'read' | 'resolved' | 'switched_off' | 'recent';

/** The output that pg-boss keeps: ids, the type, and the result. Never an address (RC05). */
type MailOutcome = Record<string, unknown> & { noticeId: string; sent: boolean };

interface Claim {
  logId: string;
  email: string;
  tenantName: string;
}

/**
 * The handler of `notices.mail` (notices plan, step 6). It runs in the API process (`JOBS_ROLE` `api` or
 * `all`), 5 minutes after the notice. It sends nothing when the notice is gone, read, or resolved, when the
 * switch of the user is off, or when the user got a notice e-mail of the same type in the last 24 hours.
 * No quiet hours.
 *
 * Atomic claim (CLAUDE.md 1.D): one tenant transaction takes the advisory lock of the user and the type
 * (`pg_advisory_xact_lock`), does the checks, and writes the `notice_mail_log` row. Thus two parallel jobs
 * of the same user and type cannot both pass the 24-hour check. The e-mail goes out after the commit, so the
 * lock is not held during the SMTP dialog. A failed send deletes the log row and throws: the runner retries
 * a transient error. A retry after a sent e-mail finds the log row and sends nothing (idempotent). A crash
 * between the commit and the send loses that e-mail: the job prefers no e-mail to a second e-mail.
 */
@Injectable()
export class NoticeMailJobs implements OnModuleInit {
  private readonly logger = getLogger('notices-mail');

  constructor(
    private readonly eventJobs: EventJobs,
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    @Inject(MAIL_PORT) private readonly mail: MailPort,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onModuleInit(): void {
    if (!this.config.runsScheduledJobs) return;
    this.eventJobs.register({
      type: NOTICES_MAIL_JOB,
      queues: NOTICES_MAIL_QUEUES,
      expireInSeconds: NOTICE_MAIL_EXPIRE_SECONDS,
      retry: NOTICE_MAIL_RETRY,
      handle: (data) => this.handle(data),
    });
  }

  async handle(data: unknown): Promise<MailOutcome> {
    const job = parseNoticeMailData(data);
    if (!job) throw new InvalidNoticeMailPayloadError();
    const claim = await this.prisma
      .forTenant(job.tenantId)
      .$transaction((tx) => this.claim(tx, job));
    if (typeof claim === 'string') return this.skipped(job, claim);
    const content = CONTENT[job.type];
    try {
      await this.mail.send({
        to: claim.email,
        template: content.template,
        data: {
          url: this.webUrl(content.path),
          tenantName: claim.tenantName,
          accountUrl: this.webUrl(ACCOUNT_PATH),
        },
      });
    } catch (error) {
      // Nobody received the e-mail: remove the claim, so that a retry can send it.
      await this.prisma
        .forTenant(job.tenantId)
        .noticeMailLog.deleteMany({ where: { id: claim.logId } });
      throw error;
    }
    return { noticeId: job.noticeId, type: job.type, sent: true };
  }

  /** The checks and the log row, under the lock of the user and the type. A string is the skip reason. */
  private async claim(tx: TenantTx, job: NoticeMailJobData): Promise<Claim | SkipReason> {
    const lockKey = `${NOTICES_MAIL_JOB}:${job.userId}:${job.type}`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;
    const notice = await tx.notice.findFirst({
      where: { id: job.noticeId, userId: job.userId, type: job.type },
      select: { readAt: true, resolvedAt: true },
    });
    if (!notice) return 'gone';
    if (notice.resolvedAt) return 'resolved';
    if (notice.readAt) return 'read';
    const user = await tx.user.findUnique({
      where: { id: job.userId },
      select: { email: true, urgentNoticeEmail: true },
    });
    if (!user) return 'gone';
    if (!user.urgentNoticeEmail) return 'switched_off';
    const now = this.clock.now();
    const recent = await tx.noticeMailLog.findFirst({
      where: {
        userId: job.userId,
        type: job.type,
        sentAt: { gt: new Date(now.getTime() - NOTICE_MAIL_WINDOW_MS) },
      },
      select: { id: true },
    });
    if (recent) return 'recent';
    const tenant = await tx.tenant.findUnique({
      where: { id: job.tenantId },
      select: { name: true },
    });
    if (!tenant) return 'gone';
    const logId = randomUUID();
    await tx.noticeMailLog.create({
      data: { id: logId, tenantId: job.tenantId, userId: job.userId, type: job.type, sentAt: now },
    });
    return { logId, email: user.email, tenantName: tenant.name };
  }

  private skipped(job: NoticeMailJobData, reason: SkipReason): MailOutcome {
    this.logger.info(
      { tenantId: job.tenantId, noticeId: job.noticeId, type: job.type, reason },
      'no notice e-mail',
    );
    return { noticeId: job.noticeId, type: job.type, sent: false, reason };
  }

  private webUrl(path: string): string {
    return `${this.config.PUBLIC_WEB_URL.replace(/\/+$/, '')}${path}`;
  }
}
