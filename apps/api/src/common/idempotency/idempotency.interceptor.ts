import { Injectable } from '@nestjs/common';
import type { CallHandler, ExecutionContext, NestInterceptor } from '@nestjs/common';
import { HEADERS, IdempotencyKey as IdempotencyKeySchema } from '@personallife/contracts';
import type { Response } from 'express';
import type { Observable } from 'rxjs';
import { from, of, switchMap, tap } from 'rxjs';
import type { RequestWithPrincipal } from '../../authz/principal';
import { sha256Hex } from '../../crypto/crypto.service';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../tenancy/prisma.service';
import { getLogger } from '../../telemetry/logger';
import { DomainError, ValidationError } from '../errors/domain-error';

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** Hash of the request identity: method, path, and body. Exported for unit tests. */
export function requestHash(method: string, path: string, body: unknown): string {
  return sha256Hex(`${method.toUpperCase()} ${path}\n${JSON.stringify(body ?? null)}`);
}

export function idempotencyScope(request: RequestWithPrincipal): string | null {
  const principal = request.principal;
  if (!principal) return null;
  return principal.kind === 'user' ? `user:${principal.userId}` : `link:${principal.linkId}`;
}

/**
 * `Idempotency-Key` support (section 7.4). The stored response is scoped by the actor and replayed on a
 * repeat with the same payload. A repeat with a different payload gets 422 `IDEMPOTENCY_KEY_REUSED`.
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  private readonly logger = getLogger('idempotency');

  constructor(private readonly prisma: PrismaService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const request = http.getRequest<RequestWithPrincipal>();
    const response = http.getResponse<Response>();
    const rawKey = request.header(HEADERS.idempotencyKey);
    if (!rawKey || !MUTATING.has(request.method)) return next.handle();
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

    return from(client.idempotencyKey.findUnique({ where: { scope_key: { scope, key } } })).pipe(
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
                    response: (body ?? null) as Prisma.InputJsonValue,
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
