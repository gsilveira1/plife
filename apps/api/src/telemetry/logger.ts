import { Injectable } from '@nestjs/common';
import type { LoggerService } from '@nestjs/common';
import { trace } from '@opentelemetry/api';
import pino from 'pino';
import type { DestinationStream, Logger } from 'pino';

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

/** Prisma error classes start with this prefix (`PrismaClientValidationError`, `PrismaClientKnownRequestError`). */
const PRISMA_ERROR_PREFIX = 'PrismaClient';
/** Depth limit of the `cause` chain, so that a cyclic chain cannot stop the logger. */
const MAX_CAUSE_DEPTH = 5;

function isPrismaError(value: unknown): value is Error & { code?: unknown; meta?: unknown } {
  return value instanceof Error && value.name.startsWith(PRISMA_ERROR_PREFIX);
}

/**
 * Prisma messages contain the query arguments (names, phones, answers). Keep only the class name, the
 * error code, and the model name (S6, RC05). The message and the stack are never written. The class name
 * goes in `type`, as in the standard serializer, because the redact path `*.name` removes a `name` key.
 */
function serializePrismaError(
  error: Error & { code?: unknown; meta?: unknown },
): Record<string, unknown> {
  const out: Record<string, unknown> = { type: error.name };
  if (typeof error.code === 'string') out['code'] = error.code;
  const meta = error.meta;
  if (meta && typeof meta === 'object' && 'modelName' in meta) {
    const modelName = (meta as { modelName?: unknown }).modelName;
    if (typeof modelName === 'string') out['meta'] = { modelName };
  }
  return out;
}

/**
 * pino `err` serializer. A Prisma error keeps only safe fields. A different error uses the standard
 * serializer, but a Prisma error in its `cause` chain is replaced, because the standard serializer
 * adds the messages of the causes to the message.
 */
export function serializeError(value: unknown, depth = 0): unknown {
  if (isPrismaError(value)) return serializePrismaError(value);
  if (!(value instanceof Error)) return value;
  const cause = (value as { cause?: unknown }).cause;
  if (cause === undefined || depth >= MAX_CAUSE_DEPTH) return pino.stdSerializers.err(value);
  const copy = Object.create(Object.getPrototypeOf(value) as object) as Error;
  Object.defineProperties(copy, Object.getOwnPropertyDescriptors(value));
  Object.defineProperty(copy, 'cause', { value: undefined, enumerable: false, configurable: true });
  const serialized = pino.stdSerializers.err(copy) as unknown as Record<string, unknown>;
  serialized['cause'] = serializeError(cause, depth + 1);
  return serialized;
}

let root: Logger | undefined;

export function createRootLogger(level: string, destination?: DestinationStream): Logger {
  const options: pino.LoggerOptions = {
    level,
    serializers: { err: serializeError },
    redact: { paths: REDACT_PATHS, censor: '[redacted]' },
    base: { service: 'personallife-api' },
    mixin() {
      const span = trace.getActiveSpan();
      if (!span) return {};
      const context = span.spanContext();
      return { traceId: context.traceId, spanId: context.spanId };
    },
  };
  root = destination ? pino(options, destination) : pino(options);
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
