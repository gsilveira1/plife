import { Inject, Injectable } from '@nestjs/common';
import { ThrottlerStorage } from '@nestjs/throttler';
import { metrics } from '@opentelemetry/api';
import { APP_CONFIG } from '../config/app-config';
import type { AppConfig } from '../config/app-config';
import { sha256Hex } from '../crypto/crypto.service';
import type { AuthMailJobData } from '../jobs/job-definitions';
import { getLogger } from '../telemetry/logger';

const HOUR_MS = 3600_000;
const DAY_MS = 24 * HOUR_MS;

/** The value of the `alert` field of the log. The alert rule of the monitoring matches it. */
export const AUTH_MAIL_LIMIT_ALERT = 'auth.mail_limit';

/** The public routes that send an auth e-mail. */
export type AuthMailRoute = 'register' | 'forgot-password';

export const authMailLimitedCounter = metrics
  .getMeter('personallife-api')
  .createCounter('personallife.auth.mail_limited', {
    description:
      'Auth e-mails that a limit stopped (P2-S3): limit.kind ip_daily or global_hourly. The route still answers 202.',
  });

/** The address of the client as the logs show it: the first 16 hex characters of its SHA-256. */
export function ipHashOf(ip: string | undefined): string {
  return ip ? sha256Hex(ip).slice(0, 16) : 'unknown';
}

/**
 * P2-S3 (patch 2, wave C): the limits of the auth e-mails.
 * - For each IP address: `authMailIpDailyLimit` sign-ups and password reset requests in 24 hours.
 * - For the platform: `authMailGlobalHourlyLimit` auth e-mails in one hour (the `auth.mail` job).
 * Over a limit the caller sends no e-mail, but the route still answers 202 (no enumeration). The service
 * writes a log with `alert=auth.mail_limit` and increments `personallife.auth.mail_limited`; the alert rule
 * of the monitoring sends the notification (`infra/fly/README.md`, section 6).
 *
 * Limit: the counters use the throttler storage of `ThrottlerModule`, which is in the memory of each API
 * machine. With N machines, the real limits are N times the values, and a restart sets the counters to zero.
 * Production runs one API machine (`fly.api.toml`). Move the counters to PostgreSQL before more machines run.
 */
@Injectable()
export class AuthMailLimits {
  private readonly logger = getLogger('auth');

  constructor(
    @Inject(ThrottlerStorage) private readonly storage: ThrottlerStorage,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Counts one request of `ip`. Returns false when the daily limit of the address is reached. */
  async allowIp(ip: string | undefined, route: AuthMailRoute): Promise<boolean> {
    const limit = this.config.authMailIpDailyLimit;
    const ipHash = ipHashOf(ip);
    if (await this.hit(`auth-mail-ip:${ip ?? 'unknown'}`, DAY_MS, limit, 'auth-mail-ip')) {
      return true;
    }
    authMailLimitedCounter.add(1, { 'limit.kind': 'ip_daily', 'auth.route': route });
    this.logger.warn(
      { alert: AUTH_MAIL_LIMIT_ALERT, limit: 'ip_daily', max: limit, route, ipHash },
      'auth e-mail not sent: the daily limit of this IP address is reached',
    );
    return false;
  }

  /** Counts one auth e-mail of the platform. Returns false when the hourly limit is reached. */
  async allowGlobal(data: AuthMailJobData): Promise<boolean> {
    const limit = this.config.authMailGlobalHourlyLimit;
    if (await this.hit('auth-mail-global', HOUR_MS, limit, 'auth-mail-global')) return true;
    authMailLimitedCounter.add(1, { 'limit.kind': 'global_hourly', 'mail.kind': data.kind });
    this.logger.error(
      {
        alert: AUTH_MAIL_LIMIT_ALERT,
        limit: 'global_hourly',
        max: limit,
        kind: data.kind,
        subjectId: data.subjectId,
      },
      'auth e-mail not sent: the hourly limit of the platform is reached',
    );
    return false;
  }

  /** A sliding window: each hit expires `ttlMs` after it. A request over the limit is not counted. */
  private async hit(key: string, ttlMs: number, limit: number, name: string): Promise<boolean> {
    const record = await this.storage.increment(key, ttlMs, limit, 0, name);
    return !record.isBlocked;
  }
}
