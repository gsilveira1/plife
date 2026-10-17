import { Injectable } from '@nestjs/common';
import type { CallHandler, ExecutionContext, NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { HEADERS, IdempotencyKey as IdempotencyKeySchema } from '@personallife/contracts';
import type { Response } from 'express';
import type { Observable } from 'rxjs';
import { from, of, switchMap, tap } from 'rxjs';
import type { RequestWithPrincipal } from '../../authz/principal';
import { sha256Hex } from '../../crypto/crypto.service';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../tenancy/prisma.service';
import { getLogger } from '../../telemetry/logger';
import { Clock } from '../clock';
import { SKIP_IDEMPOTENCY_KEY } from '../decorators/skip-idempotency.decorator';
import { DomainError, ValidationError } from '../errors/domain-error';

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** A stored response is replayed for 24 hours. After that, the key is free and the purge job deletes it. */
export const IDEMPOTENCY_TTL_MS = 24 * 3600 * 1000;

export function idempotencyExpiry(now: Date): Date {
  return new Date(now.getTime() + IDEMPOTENCY_TTL_MS);
}

/** Hash of the request identity: method, path, and body. Exported for unit tests. */
export function requestHash(method: string, path: string, body: unknown): string {
  return sha256Hex(`${method.toUpperCase()} ${path}\n${JSON.stringify(body ?? null)}`);
}

export function idempotencyScope(request: RequestWithPrincipal): string | null {
  const principal = request.principal;
  if (!principal) return null;
  return principal.kind === 'user' ? `user:${principal.userId}` : `link:${principal.linkId}`;
}

function isIdField(field: string): boolean {
  return field === 'id' || field.endsWith('Id');
}

function idFieldsOf(value: unknown): Record<string, string> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const out: Record<string, string> = {};
  for (const [field, fieldValue] of Object.entries(value as Record<string, unknown>)) {
    if (isIdField(field) && typeof fieldValue === 'string') out[field] = fieldValue;
  }
  return out;
}

/**
 * The replay body that the store keeps (S3/A7): only the top-level string fields `id` and `...Id` of the
 * response. Ids are not personal data and not secrets, and the body stays small (a session with 30 sets
 * no longer stores 30 set rows for each key). An array keeps the id fields of each element. A scalar
 * becomes null. A replay returns this body with the stored status and `Idempotency-Replayed: true`;
 * a caller that needs the full resource reads it again by its id.
 */
export function replayBody(body: unknown): Prisma.InputJsonValue | null {
  if (Array.isArray(body)) return body.map((element) => idFieldsOf(element));
  return idFieldsOf(body);
}

/**
 * `Idempotency-Key` support (section 7.4). The stored response is scoped by the actor and replayed on a
 * repeat with the same payload for 24 hours. A repeat with a different payload gets 422
 * `IDEMPOTENCY_KEY_REUSED`. A route marked `@SkipIdempotency()` (secrets) ignores the header.
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  private readonly logger = getLogger('idempotency');

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly reflector: Reflector,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const request = http.getRequest<RequestWithPrincipal>();
    const response = http.getResponse<Response>();
    const rawKey = request.header(HEADERS.idempotencyKey);
    if (!rawKey || !MUTATING.has(request.method)) return next.handle();
    const skip = this.reflector.getAllAndOverride<boolean | undefined>(SKIP_IDEMPOTENCY_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (skip) return next.handle();
    const parsedKey = IdempotencyKeySchema.safeParse(rawKey);
    if (!parsedKey.success)
      throw new ValidationError('Invalid Idempotency-Key header', [
        { path: 'Idempotency-Key', message: 'Between 8 and 128 characters' },
      ]);
    const key = parsedKey.data;
    const scope = idempotencyScope(request);
    if (!scope) return next.handle();
    const tenantId = request.principal?.tenantId ?? null;
    const hash = requestHash(request.method, request.path, request.body);
    const client = tenantId ? this.prisma.forTenant(tenantId) : this.prisma.base;
    const now = this.clock.now();

    const lookup = async () => {
      const stored = await client.idempotencyKey.findUnique({
        where: { scope_key: { scope, key } },
      });
      if (!stored || stored.expiresAt > now) return stored;
      // Expired: the key is free again. The purge job deletes the other expired rows.
      await client.idempotencyKey.deleteMany({
        where: { scope, key, expiresAt: { lte: now } },
      });
      return null;
    };

    return from(lookup()).pipe(
      switchMap((stored) => {
        if (stored) {
          if (stored.requestHash !== hash)
            throw new DomainError(
              'IDEMPOTENCY_KEY_REUSED',
              422,
              'Idempotency-Key was already used with a different payload',
            );
          response.status(stored.statusCode);
          response.setHeader('Idempotency-Replayed', 'true');
          return of(stored.response);
        }
        return next.handle().pipe(
          switchMap((body) =>
            from(
              client.idempotencyKey
                .create({
                  data: {
                    scope,
                    key,
                    tenantId,
                    requestHash: hash,
                    statusCode: response.statusCode,
                    response: replayBody(body) ?? Prisma.JsonNull,
                    expiresAt: idempotencyExpiry(now),
                  },
                })
                .then(() => body)
                .catch((error: unknown) => {
                  if (
                    error instanceof Prisma.PrismaClientKnownRequestError &&
                    error.code === 'P2002'
                  ) {
                    // A concurrent request stored the same key first. The response of this request is still valid.
                    this.logger.warn({ scope }, 'idempotency key stored concurrently');
                    return body;
                  }
                  throw error;
                }),
            ),
          ),
          tap(() => response.setHeader('Idempotency-Replayed', 'false')),
        );
      }),
    );
  }
}
