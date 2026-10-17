import { z } from 'zod';
import { uuid, isoDateTime } from './common.js';

export const UserProfile = z.object({
  id: uuid,
  email: z.string(),
  name: z.string(),
  mfaEnabled: z.boolean(),
  createdAt: isoDateTime,
});
export type UserProfile = z.infer<typeof UserProfile>;

export const UpdateProfileRequest = z.object({
  name: z.string().trim().min(2).max(120),
});
export type UpdateProfileRequest = z.infer<typeof UpdateProfileRequest>;

/** Tenant-level user management (TENANT_OWNER). Used when studios exist; the model is ready now. */
export const TenantMember = z.object({
  userId: uuid,
  email: z.string(),
  name: z.string(),
  roleKeys: z.array(z.string()),
});
export type TenantMember = z.infer<typeof TenantMember>;
