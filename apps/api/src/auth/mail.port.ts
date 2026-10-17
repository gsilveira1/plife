import { Injectable } from '@nestjs/common';
import { sha256Hex } from '../crypto/crypto.service';
import { getLogger } from '../telemetry/logger';

export const MAIL_PORT = Symbol('MAIL_PORT');

export interface MailMessage {
  to: string;
  template: 'password-reset';
  data: Record<string, string>;
}

/** Outgoing e-mail port. Wave 2 adds a real transport; the foundation ships a logging implementation. */
export interface MailPort {
  send(message: MailMessage): Promise<void>;
}

/**
 * Logging transport (RC05): logs the template and a hash of the recipient, never the address.
 * Outside production it also logs the reset URL under `devOnly`, so that a developer can finish the flow.
 */
@Injectable()
export class LoggingMailAdapter implements MailPort {
  private readonly logger = getLogger('mail');

  constructor(private readonly production: boolean) {}

  async send(message: MailMessage): Promise<void> {
    const entry: Record<string, unknown> = {
      template: message.template,
      recipientHash: sha256Hex(message.to).slice(0, 16),
    };
    if (!this.production) entry['devOnly'] = message.data;
    this.logger.info(entry, 'mail queued (logging transport)');
  }
}
