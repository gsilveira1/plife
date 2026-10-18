import { Injectable } from '@nestjs/common';
import { sha256Hex } from '../crypto/crypto.service';
import { getLogger } from '../telemetry/logger';
import type { MailTemplate, MailTemplateData } from './mail-templates';

export const MAIL_PORT = Symbol('MAIL_PORT');

export interface MailMessage {
  to: string;
  template: MailTemplate;
  data: MailTemplateData;
}

/**
 * Outgoing e-mail port. Patch 2: `MAIL_TRANSPORT=smtp` uses `SmtpMailAdapter` (Mailpit in local runs, tests,
 * and production); `log` uses `LoggingMailAdapter`. An adapter throws on a failed delivery; the `auth.mail`
 * job classifies the error (retry or dead letter).
 */
export interface MailPort {
  send(message: MailMessage): Promise<void>;
}

/** The recipient as the logs show it (RC05): the first 16 hex characters of its SHA-256, never the address. */
export function recipientHash(to: string): string {
  return sha256Hex(to.trim().toLowerCase()).slice(0, 16);
}

/**
 * Logging transport (RC05): logs the template and a hash of the recipient, never the address.
 * When `logLinks` is true it also logs the link under `devOnly`, so that a developer or the operator of a
 * preview app can finish the flow (`AppConfig.mailLogLinks`, P2-A2).
 */
@Injectable()
export class LoggingMailAdapter implements MailPort {
  private readonly logger = getLogger('mail');

  constructor(private readonly logLinks: boolean) {}

  async send(message: MailMessage): Promise<void> {
    const entry: Record<string, unknown> = {
      template: message.template,
      recipientHash: recipientHash(message.to),
    };
    if (this.logLinks) entry['devOnly'] = { url: message.data.url };
    this.logger.info(entry, 'mail queued (logging transport)');
  }
}
