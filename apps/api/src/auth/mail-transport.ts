import { metrics } from '@opentelemetry/api';
import type { AppConfig } from '../config/app-config';
import { getLogger } from '../telemetry/logger';
import { LoggingMailAdapter } from './mail.port';
import type { MailPort } from './mail.port';
import { SmtpMailAdapter } from './smtp-mail.adapter';

const meter = metrics.getMeter('personallife-api');
const configErrors = meter.createCounter('personallife.mail.config_errors', {
  description:
    'Mail transport settings that are not safe for the environment (for example, log in production)',
});

type MailConfig = Pick<
  AppConfig,
  'MAIL_TRANSPORT' | 'MAIL_SMTP_URL' | 'MAIL_FROM' | 'isProduction' | 'mailLogLinks'
>;

/**
 * Picks the mail transport of `MAIL_TRANSPORT` (section 16.4).
 * In production, `log` sends no e-mail: the API still starts (graceful degradation), but it logs an error
 * and increments `personallife.mail.config_errors`, so that the monitoring shows the problem. A preview app
 * (`MAIL_LOG_LINKS=true`, refused outside a preview by the config) writes the links to the log instead.
 */
export function createMailPort(config: MailConfig): MailPort {
  const logger = getLogger('mail');
  if (config.MAIL_TRANSPORT === 'smtp') {
    // The config schema requires MAIL_SMTP_URL when MAIL_TRANSPORT=smtp.
    if (!config.MAIL_SMTP_URL)
      throw new Error('MAIL_SMTP_URL is required when MAIL_TRANSPORT=smtp');
    logger.info({ transport: 'smtp' }, 'mail transport selected');
    return new SmtpMailAdapter({ url: config.MAIL_SMTP_URL, from: config.MAIL_FROM });
  }
  if (config.isProduction && !config.mailLogLinks) {
    configErrors.add(1, { 'mail.transport': 'log' });
    logger.error(
      { transport: 'log' },
      'MAIL_TRANSPORT=log in production: the auth e-mails are not sent. Set MAIL_TRANSPORT=smtp.',
    );
  } else {
    // A preview app (MAIL_LOG_LINKS=true) has no Mailpit: the operator reads the links in the log.
    logger.info({ transport: 'log', logLinks: config.mailLogLinks }, 'mail transport selected');
  }
  return new LoggingMailAdapter(config.mailLogLinks);
}
