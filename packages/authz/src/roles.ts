import type { Permission } from './permissions.js';
import { PLATFORM_PERMISSIONS, TENANT_PERMISSIONS } from './permissions.js';

export const SYSTEM_ROLE_KEYS = [
  'PLATFORM_ADMIN',
  'PLATFORM_SUPPORT',
  'TENANT_OWNER',
  'TRAINER',
] as const;
export type SystemRoleKey = (typeof SYSTEM_ROLE_KEYS)[number];

export interface SystemRoleDefinition {
  key: SystemRoleKey;
  scope: 'PLATFORM' | 'TENANT';
  description: string;
  permissions: readonly Permission[];
}

const TRAINER_PERMISSIONS: readonly Permission[] = [
  'client:read:own',
  'client:write',
  'client:pin:reset',
  'client:entitlements:write',
  'client:export',
  'anamnesis-template:read',
  'anamnesis-template:manage',
  'anamnesis:request',
  'anamnesis:read',
  'assessment:read',
  'assessment:write',
  'exercise:read',
  'exercise:write',
  'exercise-media:write',
  'service-plan:read',
  'service-plan:write',
  'sheet:read',
  'sheet:write',
  'sheet:activate',
  'link:create',
  'link:revoke',
  'training-log:read',
  'training-log:write',
  'media:upload',
  'tenant:read',
];

/**
 * The four system roles (section 5.3). The seed writes them to the `Role` table with `system = true`.
 * In the MVP the trainer that creates the account gets TENANT_OWNER + TRAINER.
 */
export const SYSTEM_ROLES: Record<SystemRoleKey, SystemRoleDefinition> = {
  PLATFORM_ADMIN: {
    key: 'PLATFORM_ADMIN',
    scope: 'PLATFORM',
    description: 'Everything in the admin console: tenants, users, library, roles, configuration.',
    permissions: PLATFORM_PERMISSIONS,
  },
  PLATFORM_SUPPORT: {
    key: 'PLATFORM_SUPPORT',
    scope: 'PLATFORM',
    description: 'Reads tenants for support, always with a reason and an audit row.',
    permissions: ['platform:tenants:read', 'platform:tenants:impersonate', 'platform:audit:read'],
  },
  TENANT_OWNER: {
    key: 'TENANT_OWNER',
    scope: 'TENANT',
    description: 'Everything inside the tenant, including users and settings.',
    permissions: TENANT_PERMISSIONS,
  },
  TRAINER: {
    key: 'TRAINER',
    scope: 'TENANT',
    description: 'Clients, anamneses, sheets, and links of the clients under own responsibility.',
    permissions: TRAINER_PERMISSIONS,
  },
};

/** Flattens the permissions of a set of role keys. Unknown keys are ignored (custom tenant roles come from the database). */
export function permissionsOf(roleKeys: readonly string[]): Permission[] {
  const out = new Set<Permission>();
  for (const key of roleKeys) {
    const role = SYSTEM_ROLES[key as SystemRoleKey];
    if (!role) continue;
    for (const p of role.permissions) out.add(p);
  }
  return [...out];
}

export function hasPermission(
  granted: ReadonlySet<string> | readonly string[],
  required: Permission,
): boolean {
  const set = granted instanceof Set ? granted : new Set(granted);
  if (set.has(required)) return true;
  // `:tenant` scope implies `:own` scope for reads.
  if (required.endsWith(':own')) {
    return set.has(required.replace(/:own$/, ':tenant'));
  }
  return false;
}
