import { metrics } from '@opentelemetry/api';
import { uuid } from '@personallife/contracts';
import type { RequestWithPrincipal, UserPrincipal } from '../authz/principal';
import { decodeClientCursor } from '../clients/cursor';
import type { ClientCursor } from '../clients/cursor';
import { ForbiddenError, ValidationError } from '../common/errors/domain-error';
import { Prisma } from '../generated/prisma/client';

/** The reasons of a 409 that the database gave (not the checks of the service). */
export type ServicePlanConflictReason = 'name-taken' | 'in-use-race' | 'parallel-assign';

const conflictCounter = metrics
  .getMeter('personallife-api')
  .createCounter('personallife.service_plans.db_conflicts', {
    description: 'Service plan writes that a database constraint refused (409)',
  });

export function countDbConflict(reason: ServicePlanConflictReason): void {
  conflictCounter.add(1, { reason });
}

export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

export function isForeignKeyViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003';
}

/** The active tenant of the user. A platform user outside an impersonation has none (403). */
export function tenantOf(user: UserPrincipal): string {
  if (!user.tenantId) throw new ForbiddenError('No active tenant');
  return user.tenantId;
}

/** The user of a `@RequirePermission` route. The guard lets only a user principal reach it. */
export function userOf(request: RequestWithPrincipal): UserPrincipal {
  if (request.principal?.kind !== 'user') throw new Error('User principal expected');
  return request.principal;
}

/**
 * Decodes the `name, id` cursor of the plan list (the codec of the clients list). The id goes to a `uuid`
 * column, so an id that is not a UUID is a 400, not a database error (500).
 */
export function decodePlanCursor(raw: string): ClientCursor {
  const cursor = decodeClientCursor(raw);
  if (!uuid.safeParse(cursor.id).success) {
    throw new ValidationError('Invalid cursor', [
      { path: 'cursor', message: 'The id of the cursor is not a UUID' },
    ]);
  }
  return cursor;
}
