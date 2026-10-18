import { createTransport } from 'nodemailer';
import { TransientJobError } from '../jobs/job-errors';
import { getLogger } from '../telemetry/logger';
import { renderMail } from './mail-templates';
import type { MailMessage, MailPort } from './mail.port';
import { recipientHash } from './mail.port';

/** The nodemailer error codes of a lost or slow connection. A retry can help. */
const TRANSIENT_SMTP_CODES = new Set(['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EDNS']);

/**
 * A failed SMTP delivery. It keeps only the nodemailer code and the SMTP reply code, never the message of
 * the server: the message can contain the address of the recipient (RC05).
 */
export class MailDeliveryError extends Error {
  override readonly name = 'MailDeliveryError';
  /** The nodemailer code (for example `EENVELOPE`), read by `errorCodes` of the job runner. */
  readonly code: string;
  /** `SMTP_<reply code>`, for example `SMTP_550`. */
  readonly originalCode: string | undefined;

  constructor(code: string, responseCode: number | undefined) {
    super(`SMTP delivery failed (${code}${responseCode ? `, ${responseCode}` : ''})`);
    this.code = code;
    this.originalCode = responseCode ? `SMTP_${responseCode}` : undefined;
  }
}

/**
 * Maps a nodemailer error to the retry classes of the job runner (CLAUDE.md 1.D):
 * - an SMTP reply 4xx (temporary failure), a lost connection, a time-out, or a DNS failure: a
 *   `TransientJobError`, so that pg-boss retries the job up to `JOBS_RETRY_LIMIT`;
 * - all other errors (an SMTP reply 5xx, a bad envelope, an auth error): a permanent `MailDeliveryError`,
 *   so that the job goes to the dead-letter queue at once.
 */
export function classifySmtpError(error: unknown): Error {
  const record = (error ?? {}) as Record<string, unknown>;
  const code = typeof record['code'] === 'string' ? record['code'] : 'EUNKNOWN';
  const responseCode =
    typeof record['responseCode'] === 'number' ? record['responseCode'] : undefined;
  const delivery = new MailDeliveryError(code, responseCode);
  const temporaryReply = responseCode !== undefined && responseCode >= 400 && responseCode < 500;
  const lostConnection = responseCode === undefined && TRANSIENT_SMTP_CODES.has(code);
  if (temporaryReply || lostConnection) {
    return new TransientJobError('Temporary SMTP failure', { cause: delivery });
  }
  return delivery;
}

export interface SmtpMailOptions {
  /** `smtp://host:port` or `smtps://user:password@host:port`. */
  url: string;
  from: string;
  /** Time-out of the connection, the greeting, and each SMTP command. Default: 10 s. */
  timeoutMs?: number;
}

/**
 * SMTP transport with nodemailer (`MAIL_TRANSPORT=smtp`, section 16.4). Mailpit receives the e-mails in
 * local runs, in tests, and in production; with a real provider, Mailpit relays them (`MP_SMTP_RELAY_*`).
 * The logs keep the template and the hash of the recipient only (RC05).
 */
export class SmtpMailAdapter implements MailPort {
  private readonly logger = getLogger('mail');
  private readonly transporter;

  constructor(private readonly options: SmtpMailOptions) {
    const timeout = options.timeoutMs ?? 10_000;
    this.transporter = createTransport({
      url: options.url,
      connectionTimeout: timeout,
      greetingTimeout: timeout,
      socketTimeout: timeout,
      // Do not write the SMTP dialog (with the addresses) to a log.
      logger: false,
      debug: false,
    });
  }

  async send(message: MailMessage): Promise<void> {
    const rendered = renderMail(message.template, message.data);
    const recipient = recipientHash(message.to);
    let messageId: string | undefined;
    try {
      const info = await this.transporter.sendMail({
        from: this.options.from,
        to: message.to,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
      });
      messageId = info.messageId;
    } catch (error) {
      const classified = classifySmtpError(error);
      const delivery = (classified.cause ?? classified) as MailDeliveryError;
      this.logger.warn(
        {
          template: message.template,
          recipientHash: recipient,
          errorCode: delivery.code,
          smtpCode: delivery.originalCode,
          transient: classified instanceof TransientJobError,
        },
        'mail delivery failed (smtp transport)',
      );
      throw classified;
    }
    this.logger.info(
      { template: message.template, recipientHash: recipient, messageId },
      'mail sent (smtp transport)',
    );
  }
}
