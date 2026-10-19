import { Inject, Injectable } from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';
import { Clock } from '../common/clock';
import { APP_CONFIG } from '../config/app-config';
import type { AppConfig } from '../config/app-config';
import { randomToken, sha256Hex } from '../crypto/crypto.service';
import { EventJobs } from '../jobs/event-jobs';
import { AUTH_MAIL_JOB, AUTH_MAIL_QUEUES, parseAuthMailData } from '../jobs/job-definitions';
import type { AuthMailJobData } from '../jobs/job-definitions';
import { PrismaService } from '../tenancy/prisma.service';
import { getLogger } from '../telemetry/logger';
import { AuthMailLimits } from './auth-mail-limits';
import { MAIL_PORT } from './mail.port';
import type { MailPort } from './mail.port';
import { PendingRegistrationsRepository } from './pending-registrations.repository';

/** The time that an `auth.mail` job can stay active: the SMTP time-outs are 10 s for each step. */
export const AUTH_MAIL_EXPIRE_SECONDS = 5 * 60;

/** The payload of a job is not valid. A retry cannot help: the job goes to the dead-letter queue at once. */
export class InvalidAuthMailPayloadError extends Error {
  override readonly name = 'InvalidAuthMailPayloadError';
  constructor() {
    super('The payload of auth.mail is not valid');
  }
}

/** The output that pg-boss keeps: the kind, the id, and the result. Never an address or a token. */
type MailOutcome = Record<string, unknown> & { kind: string; sent: boolean };

/**
 * The handler of `auth.mail` (review S8, section 16.4). It runs in the API process (`JOBS_ROLE` `api` or
 * `all`). The payload holds ids only; the job reads the address from the database and makes the tokens.
 * - REGISTER_CONFIRM: a 32-byte token; its SHA-256 goes on the pending row; the link opens the confirm page.
 *   P2-A5: the hash of the earlier token stays valid (`previousTokenHash`), so the earlier link works too.
 * - REGISTER_NOTICE: tells the user that somebody tried to register the e-mail, with the link of the
 *   forgot-password page of the PWA. It makes no token.
 * - PASSWORD_RESET: a new `PasswordResetToken` and the reset link. After the send, the older open tokens of
 *   the user become invalid (item 13).
 * P2-S2: the token goes in the fragment of the link (`#token=`), so that nginx and the Referer never see it.
 * P2-S3: over the hourly limit of the platform, the job sends nothing (`AuthMailLimits`).
 * A gone subject ends the job with an info log (nothing to send). The mail transport classifies a failed
 * delivery (`SmtpMailAdapter`): the runner retries only the transient errors.
 */
@Injectable()
export class AuthMailJobs implements OnModuleInit {
  private readonly logger = getLogger('auth-mail');

  constructor(
    private readonly eventJobs: EventJobs,
    private readonly prisma: PrismaService,
    private readonly pending: PendingRegistrationsRepository,
    private readonly limits: AuthMailLimits,
    private readonly clock: Clock,
    @Inject(MAIL_PORT) private readonly mail: MailPort,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onModuleInit(): void {
    if (!this.config.runsScheduledJobs) return;
    this.eventJobs.register({
      type: AUTH_MAIL_JOB,
      queues: AUTH_MAIL_QUEUES,
      expireInSeconds: AUTH_MAIL_EXPIRE_SECONDS,
      handle: (data) => this.handle(data),
    });
  }

  async handle(data: unknown): Promise<MailOutcome> {
    const parsed = parseAuthMailData(data);
    if (!parsed) throw new InvalidAuthMailPayloadError();
    if (!(await this.limits.allowGlobal(parsed))) {
      return { kind: parsed.kind, subjectId: parsed.subjectId, sent: false, limited: true };
    }
    switch (parsed.kind) {
      case 'REGISTER_CONFIRM':
        return this.registerConfirm(parsed);
      case 'REGISTER_NOTICE':
        return this.registerNotice(parsed);
      case 'PASSWORD_RESET':
        return this.passwordReset(parsed);
    }
  }

  private async registerConfirm(data: AuthMailJobData): Promise<MailOutcome> {
    const token = randomToken(32);
    const tokenHash = sha256Hex(token);
    const row = await this.pending.rotateToken(data.subjectId, tokenHash, this.clock.now());
    if (!row) return this.gone(data, 'the pending registration is gone or expired');
    try {
      await this.mail.send({
        to: row.email,
        template: 'register-confirm',
        data: {
          url: this.webUrl('/confirm-registration', token),
          validForMinutes: this.config.REGISTRATION_TTL_HOURS * 60,
        },
      });
    } catch (error) {
      // Nobody received this token: the link of the earlier e-mail becomes the current link again.
      await this.pending.restoreToken(data.subjectId, tokenHash);
      throw error;
    }
    return { kind: data.kind, subjectId: data.subjectId, sent: true };
  }

  private async registerNotice(data: AuthMailJobData): Promise<MailOutcome> {
    const user = await this.findUser(data.subjectId);
    if (!user) return this.gone(data, 'the user is gone');
    await this.mail.send({
      to: user.email,
      template: 'register-notice',
      data: { url: this.webUrl('/reset-password') },
    });
    return { kind: data.kind, subjectId: data.subjectId, sent: true };
  }

  private async passwordReset(data: AuthMailJobData): Promise<MailOutcome> {
    const user = await this.findUser(data.subjectId);
    if (!user) return this.gone(data, 'the user is gone');
    const token = randomToken(32);
    const expiresAt = new Date(
      this.clock.now().getTime() + this.config.PASSWORD_RESET_TTL_MINUTES * 60_000,
    );
    const created = await this.prisma.base.passwordResetToken.create({
      data: { userId: user.id, tokenHash: sha256Hex(token), expiresAt },
      select: { id: true },
    });
    try {
      await this.mail.send({
        to: user.email,
        template: 'password-reset',
        data: {
          url: this.webUrl('/reset-password', token),
          validForMinutes: this.config.PASSWORD_RESET_TTL_MINUTES,
        },
      });
    } catch (error) {
      // Nobody received this token. Remove it; a retry makes a new one. The older links stay valid.
      await this.prisma.base.passwordResetToken.deleteMany({ where: { id: created.id } });
      throw error;
    }
    // Item 13: only the newest reset link works. The older open tokens of the user become invalid.
    await this.prisma.base.passwordResetToken.deleteMany({
      where: { userId: user.id, usedAt: null, id: { not: created.id } },
    });
    return { kind: data.kind, subjectId: data.subjectId, sent: true };
  }

  private findUser(id: string): Promise<{ id: string; email: string } | null> {
    return this.prisma.base.user.findUnique({ where: { id }, select: { id: true, email: true } });
  }

  private gone(data: AuthMailJobData, reason: string): MailOutcome {
    this.logger.info({ kind: data.kind, subjectId: data.subjectId }, `no e-mail: ${reason}`);
    return { kind: data.kind, subjectId: data.subjectId, sent: false };
  }

  /**
   * A link of the PWA. P2-S2: the token is in the fragment, which the browser does not send to a server.
   * The token is base64url, so it needs no encoding.
   */
  private webUrl(path: string, token?: string): string {
    const base = this.config.PUBLIC_WEB_URL.replace(/\/+$/, '');
    return token ? `${base}${path}#token=${token}` : `${base}${path}`;
  }
}
