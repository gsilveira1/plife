import { z } from 'zod';
import { CursorQuery, isoDateTime, page, uuid } from './common.js';
import { AuditActorType, Plan } from './enums.js';
import { Email, Password } from './auth.js';
import { TemplateSchema } from './anamnesis.js';

export const AdminTenant = z.object({
  id: uuid,
  name: z.string(),
  plan: Plan,
  activeClients: z.number().int(),
  memberCount: z.number().int(),
  createdAt: isoDateTime,
});
export type AdminTenant = z.infer<typeof AdminTenant>;

/** Additive (wave 2, admin-console): a member of a tenant, as the admin console shows it. */
export const AdminTenantMember = z.object({
  userId: uuid,
  email: z.string(),
  name: z.string(),
  mfaEnabled: z.boolean(),
  roleKeys: z.array(z.string()),
  createdAt: isoDateTime,
});
export type AdminTenantMember = z.infer<typeof AdminTenantMember>;

export const AdminTenantDetail = AdminTenant.extend({
  updatedAt: isoDateTime,
  members: z.array(AdminTenantMember),
});
export type AdminTenantDetail = z.infer<typeof AdminTenantDetail>;

export const ListTenantsQuery = CursorQuery.extend({
  q: z.string().trim().max(120).optional(),
  plan: Plan.optional(),
});
export type ListTenantsQuery = z.infer<typeof ListTenantsQuery>;
export const TenantPage = page(AdminTenant);
export type TenantPage = z.infer<typeof TenantPage>;

export const UpdateTenantPlanRequest = z.object({
  plan: Plan,
  reason: z.string().trim().min(3).max(500),
});
export type UpdateTenantPlanRequest = z.infer<typeof UpdateTenantPlanRequest>;

/** RN05: access to a tenant with a recorded reason. The response is a short-lived access token scoped to the tenant. */
export const TenantAccessRequest = z.object({ reason: z.string().trim().min(10).max(500) });
export type TenantAccessRequest = z.infer<typeof TenantAccessRequest>;

export const TenantAccessResponse = z.object({
  accessToken: z.string(),
  expiresIn: z.number().int(),
  auditId: uuid,
  /** Additive (wave 2, admin-console): the PWA shows the tenant and the end of the access in the banner. */
  tenantId: uuid,
  tenantName: z.string(),
  expiresAt: isoDateTime,
});
export type TenantAccessResponse = z.infer<typeof TenantAccessResponse>;

export const AuditEntry = z.object({
  id: uuid,
  tenantId: uuid.nullable(),
  actorType: AuditActorType,
  actorId: z.string(),
  action: z.string(),
  targetId: z.string().nullable(),
  reason: z.string().nullable(),
  traceId: z.string().nullable(),
  createdAt: isoDateTime,
});
export type AuditEntry = z.infer<typeof AuditEntry>;

export const ListAuditQuery = CursorQuery.extend({
  tenantId: uuid.optional(),
  action: z.string().max(100).optional(),
  from: isoDateTime.optional(),
  to: isoDateTime.optional(),
});
export type ListAuditQuery = z.infer<typeof ListAuditQuery>;
export const AuditPage = page(AuditEntry);
export type AuditPage = z.infer<typeof AuditPage>;

/** RN37: plan limits live in platform configuration. `null` = no limit. */
export const PlatformConfig = z.object({
  planLimits: z.object({
    FREE: z.number().int().min(0).nullable(),
    START: z.number().int().min(0).nullable(),
    PRO: z.number().int().min(0).nullable(),
    STUDIO: z.number().int().min(0).nullable(),
  }),
  termsVersion: z.string().min(1),
});
export type PlatformConfig = z.infer<typeof PlatformConfig>;

export const AdminUser = z.object({
  id: uuid,
  email: z.string(),
  name: z.string(),
  mfaEnabled: z.boolean(),
  roleKeys: z.array(z.string()),
  tenantId: uuid.nullable(),
  createdAt: isoDateTime,
});
export type AdminUser = z.infer<typeof AdminUser>;

export const ListUsersQuery = CursorQuery.extend({
  q: z.string().trim().max(120).optional(),
  tenantId: uuid.optional(),
});
export type ListUsersQuery = z.infer<typeof ListUsersQuery>;
export const UserPage = page(AdminUser);
export type UserPage = z.infer<typeof UserPage>;

export const CreatePlatformUserRequest = z.object({
  name: z.string().trim().min(2).max(120),
  email: Email,
  password: Password,
  roleKey: z.enum(['PLATFORM_ADMIN', 'PLATFORM_SUPPORT']),
});
export type CreatePlatformUserRequest = z.infer<typeof CreatePlatformUserRequest>;

/** Additive (wave 2, admin-console): counters of the operations page. */
export const PlatformStats = z.object({
  tenantsByPlan: z.object({
    FREE: z.number().int(),
    START: z.number().int(),
    PRO: z.number().int(),
    STUDIO: z.number().int(),
  }),
  users: z.number().int(),
  activeClients: z.number().int(),
  sessionsLast24h: z.number().int(),
});
export type PlatformStats = z.infer<typeof PlatformStats>;

/** Additive (wave 2, admin-console): a platform membership row, for the removal route. */
export const PlatformMembership = z.object({
  id: uuid,
  roleKey: z.string(),
  createdAt: isoDateTime,
});
export type PlatformMembership = z.infer<typeof PlatformMembership>;

export const AdminUserDetail = AdminUser.extend({ memberships: z.array(PlatformMembership) });
export type AdminUserDetail = z.infer<typeof AdminUserDetail>;
export const AdminUserPage = page(AdminUserDetail);
export type AdminUserPage = z.infer<typeof AdminUserPage>;

/** Additive (wave 2, admin-console): the platform exercise library. `includeInactive` accepts `true` or `false`. */
export const ListExerciseLibraryQuery = CursorQuery.extend({
  q: z.string().trim().max(120).optional(),
  includeInactive: z.stringbool().default(false),
});
export type ListExerciseLibraryQuery = z.infer<typeof ListExerciseLibraryQuery>;

/** Additive (wave 2, admin-console): result of `POST /v1/admin/exercise-library/import`. */
export const ExerciseImportResult = z.object({
  total: z.number().int(),
  imported: z.number().int(),
  rejected: z.number().int(),
  unmappedValues: z.record(z.string(), z.number().int()),
});
export type ExerciseImportResult = z.infer<typeof ExerciseImportResult>;

/** Additive (wave 2, admin-console): a new version of the platform anamnesis template (`tenantId = null`). */
export const SavePlatformTemplateRequest = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  schema: TemplateSchema,
});
export type SavePlatformTemplateRequest = z.infer<typeof SavePlatformTemplateRequest>;
