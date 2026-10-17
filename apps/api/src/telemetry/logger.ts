import { Injectable } from '@nestjs/common';
import type { LoggerService } from '@nestjs/common';
import { trace } from '@opentelemetry/api';
import pino from 'pino';
import type { Logger } from 'pino';

/**
 * Local pino logger (RC05). The orchestrator will swap this file for `@personallife/telemetry`.
 * The redact list removes the fields that can carry personal data or secrets.
 */
export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-link-token"]',
  'res.headers["set-cookie"]',
  '*.password',
  '*.currentPassword',
  '*.newPassword',
  '*.pin',
  '*.token',
  '*.accessToken',
  '*.refreshToken',
  '*.mfaToken',
  '*.sessionToken',
  '*.secret',
  '*.email',
  '*.phone',
  '*.name',
  '*.answers',
  'email',
  'phone',
  'pin',
  'token',
  'password',
];

let root: Logger | undefined;

export function createRootLogger(level: string): Logger {
  root = pino({
    level,
    redact: { paths: REDACT_PATHS, censor: '[redacted]' },
    base: { service: 'personallife-api' },
    mixin() {
      const span = trace.getActiveSpan();
      if (!span) return {};
      const context = span.spanContext();
      return { traceId: context.traceId, spanId: context.spanId };
    },
  });
  return root;
}

export function getLogger(name?: string): Logger {
  if (!root) root = createRootLogger(process.env['LOG_LEVEL'] ?? 'info');
  return name ? root.child({ module: name }) : root;
}

/** Adapter so that NestJS writes its own messages through pino. */
@Injectable()
export class PinoNestLogger implements LoggerService {
  private readonly logger = getLogger('nest');

  log(message: unknown, context?: string): void {
    this.logger.info({ context }, String(message));
  }

  error(message: unknown, stack?: string, context?: string): void {
    this.logger.error({ context, stack }, String(message));
  }

  warn(message: unknown, context?: string): void {
    this.logger.warn({ context }, String(message));
  }

  debug(message: unknown, context?: string): void {
    this.logger.debug({ context }, String(message));
  }

  verbose(message: unknown, context?: string): void {
    this.logger.trace({ context }, String(message));
  }
}
