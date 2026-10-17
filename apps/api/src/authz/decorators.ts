import { SetMetadata } from '@nestjs/common';
import type { Permission } from '@personallife/authz';
import type { LinkScope } from '@personallife/contracts';

export const PERMISSION_KEY = 'personallife:permission';
export const LINK_SCOPE_KEY = 'personallife:link-scope';

/** The route needs a user session with this permission (section 5.3). Ownership checks stay in the policies. */
export const RequirePermission = (permission: Permission) =>
  SetMetadata(PERMISSION_KEY, permission);

/** The route needs a magic link session with this scope. */
export const RequireLinkScope = (scope: LinkScope) => SetMetadata(LINK_SCOPE_KEY, scope);
