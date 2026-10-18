import { metrics } from '@opentelemetry/api';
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
