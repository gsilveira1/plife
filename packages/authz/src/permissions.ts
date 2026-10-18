/**
 * Permission catalogue (section 5.3). Format: `resource:action[:scope]`.
 * The API applies these with `@RequirePermission(...)`. The PWA only hides what the user cannot use.
 * A route without a permission is denied by default.
 */
export const PERMISSIONS = [
  // clients
  'client:read:own',
  'client:read:tenant',
  'client:write',
  'client:pin:reset',
  'client:entitlements:write',
  'client:export',
  'client:delete',
  // anamnesis
  'anamnesis-template:read',
  'anamnesis-template:manage',
  'anamnesis:request',
  'anamnesis:read',
  // assessments
  'assessment:read',
  'assessment:write',
  // exercises (tenant library)
  'exercise:read',
  'exercise:write',
  // exercise media (patch 1, RN39): upload, reorder, and remove the tenant media of an exercise
  'exercise-media:write',
  // service plans of the trainer (patch 2, section 16.1): the plans and the plan of each client
  'service-plan:read',
  'service-plan:write',
  // workout sheets
  'sheet:read',
  'sheet:write',
  'sheet:activate',
  // magic links
  'link:create',
  'link:revoke',
  // training logs
  'training-log:read',
  'training-log:write',
  // media
  'media:upload',
  // tenant administration
  'tenant:read',
  'tenant:manage',
  'tenant:users:manage',
  // platform (admin console)
  'platform:tenants:read',
  'platform:tenants:manage',
  'platform:tenants:impersonate',
  'platform:users:manage',
  'platform:roles:manage',
  'platform:exercise-library:manage',
  'platform:anamnesis-template:manage',
  'platform:audit:read',
  'platform:config:manage',
  // pg-boss panel (patch 2, section 16.3): PLATFORM_ADMIN only
  'platform:jobs:read',
  'platform:jobs:manage',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const PERMISSION_SET: ReadonlySet<string> = new Set(PERMISSIONS);

export function isPermission(value: string): value is Permission {
  return PERMISSION_SET.has(value);
}

/** Permissions that only make sense on the platform scope. */
export const PLATFORM_PERMISSIONS = PERMISSIONS.filter((p) =>
  p.startsWith('platform:'),
) as readonly Permission[];

/** Permissions that only make sense inside a tenant. */
export const TENANT_PERMISSIONS = PERMISSIONS.filter(
  (p) => !p.startsWith('platform:'),
) as readonly Permission[];
