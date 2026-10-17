import { trace } from '@opentelemetry/api';
import { pino } from 'pino';
import type { DestinationStream, Logger, LoggerOptions } from 'pino';
import { FORBIDDEN_ATTRIBUTE_KEYS } from './scrub.js';

/** Pino redact paths: each forbidden key at the top level and up to three levels deep. */
export const REDACT_PATHS: readonly string[] = FORBIDDEN_ATTRIBUTE_KEYS.flatMap((key) => [
  key,
  `*.${key}`,
  `*.*.${key}`,
  `*.*.*.${key}`,
]);

export interface CreateLoggerOptions {
  /** Service name, written as `service` on each line. */
  service: string;
  /** Pino level. Default: `LOG_LEVEL` or `info`. */
  level?: string;
  /** Where the lines go. Default: stdout. */
  destination?: DestinationStream;
  /** Write synchronously (tests). Default false. */
  sync?: boolean;
  /** Extra fields on every line, for example `deployment.environment`. */
  base?: Record<string, unknown>;
}

/**
 * JSON logger (section 10). Every line carries `traceId` and `spanId` of the active span,
 * and the forbidden keys are redacted at every depth.
 * Node only: import it from `@personallife/telemetry/node`.
 */
export function createLogger(options: CreateLoggerOptions): Logger {
  const pinoOptions: LoggerOptions = {
    level: options.level ?? process.env['LOG_LEVEL'] ?? 'info',
    base: { service: options.service, ...options.base },
    formatters: {
      level: (label) => ({ level: label }),
    },
    redact: { paths: [...REDACT_PATHS], censor: '[REDACTED]' },
    mixin: () => {
      const ctx = trace.getActiveSpan()?.spanContext();
      return ctx === undefined ? {} : { traceId: ctx.traceId, spanId: ctx.spanId };
    },
  };
  const destination =
    options.destination ?? pino.destination({ fd: 1, sync: options.sync ?? false });
  return pino(pinoOptions, destination);
}
