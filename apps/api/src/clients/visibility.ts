import { hasPermission } from '@personallife/authz';
import type { UserPrincipal } from '../authz/principal';

/** Scope of a list: a `trainerId` constraint, or `empty` when the user may not see what was requested. */
export interface ListScope {
  trainerId: string | undefined;
  empty: boolean;
}

/**
 * Which clients a list shows (section 5.3): `client:read:tenant` sees every client of the tenant,
 * `client:read:own` only the clients where `trainerId` is the user. A `trainerId` filter narrows both.
 * A trainer that asks for the clients of a colleague gets an empty list, never a leak.
 */
export function listScope(user: UserPrincipal, requestedTrainerId: string | undefined): ListScope {
  if (hasPermission(user.permissions, 'client:read:tenant')) {
    return { trainerId: requestedTrainerId, empty: false };
  }
  const own = user.userId;
  return {
    trainerId: own,
    empty: requestedTrainerId !== undefined && requestedTrainerId !== own,
  };
}
