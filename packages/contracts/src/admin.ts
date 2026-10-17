import { z } from 'zod';
import { CursorQuery, isoDateTime, page, uuid } from './common.js';
import { AuditActorType, Plan } from './enums.js';
import { Email, Password } from './auth.js';

export const AdminTenant = z.object({
  id: uuid,
  name: z.string(),
  plan: Plan,
  activeClients: z.number().int(),
  memberCount: z.number().int(),
  createdAt: isoDateTime,
});
export type AdminTenant = z.infer<typeof AdminTenant>;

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
