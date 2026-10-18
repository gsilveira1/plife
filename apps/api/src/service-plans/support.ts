import { metrics } from '@opentelemetry/api';
import type { RequestWithPrincipal, UserPrincipal } from '../authz/principal';
import { ForbiddenError } from '../common/errors/domain-error';
import { cursorField, jsonCursor } from '../common/pagination/keyset-cursor';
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
 * The `name, id` cursor of the plan list (the format of the clients list). The id goes to a `uuid` column,
 * so an id that is not a UUID is a 400, not a database error (500).
 */
export const PLAN_CURSOR = jsonCursor(
  { name: cursorField.text, id: cursorField.uuid },
  { name: 'n', id: 'i' },
);
