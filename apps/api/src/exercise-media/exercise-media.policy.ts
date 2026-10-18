import { ForbiddenError, NotFoundError } from '../common/errors/domain-error';
import type { MediaOwnerScope } from './media-owner-scope';

/** The fields of a media row that the ownership check reads. */
export interface OwnedMedia {
  tenantId: string | null;
  exerciseId: string;
  deletedAt: Date | null;
}

/** The fields of an exercise row that the target check reads. */
export interface MediaTarget {
  tenantId: string | null;
}

const NOT_FOUND = 'Media item not found';

/**
 * Ownership of the exercise media (section 5.3: the guard opens the route, the policy decides on the row).
 * RLS is the second barrier: a tenant never reads the rows of another tenant.
 */
export class ExerciseMediaPolicy {
  /**
   * RN37: a tenant adds media to its own exercises and to the platform exercises. The platform adds media
   * only to the platform exercises. Another target answers 404, so the route does not tell that it exists.
   */
  static canTarget(scope: Pick<MediaOwnerScope, 'tenantId'>, exercise: MediaTarget): boolean {
    return exercise.tenantId === null || exercise.tenantId === scope.tenantId;
  }

  /** True when the row belongs to the owner of the scope and to the exercise of the path, and is not deleted. */
  static owns(
    scope: Pick<MediaOwnerScope, 'tenantId'>,
    exerciseId: string,
    row: OwnedMedia,
  ): boolean {
    return row.tenantId === scope.tenantId && row.exerciseId === exerciseId && !row.deletedAt;
  }

  /**
   * Throws when the scope cannot change the row:
   * - no row, a deleted row, a row of another exercise, or a row of another tenant: 404;
   * - a platform row in a tenant scope: 403 (the platform media is managed in the admin console).
   */
  static assertWritable<T extends OwnedMedia>(
    scope: Pick<MediaOwnerScope, 'tenantId'>,
    exerciseId: string,
    row: T | null,
  ): asserts row is T {
    if (!row || row.deletedAt || row.exerciseId !== exerciseId) throw new NotFoundError(NOT_FOUND);
    if (row.tenantId === null && scope.tenantId !== null)
      throw new ForbiddenError('Platform media is managed in the admin console');
    if (!ExerciseMediaPolicy.owns(scope, exerciseId, row)) throw new NotFoundError(NOT_FOUND);
  }
}
