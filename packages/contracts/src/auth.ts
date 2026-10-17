import { z } from 'zod';
import { uuid, isoDateTime } from './common.js';
import { Plan, RoleScope } from './enums.js';

export const Email = z.email().max(254).transform((v) => v.trim().toLowerCase());

/** Password policy for admins and trainers. */
export const Password = z
  .string()
  .min(10, 'A senha deve ter pelo menos 10 caracteres')
  .max(128);

export const RegisterTrainerRequest = z.object({
  name: z.string().trim().min(2).max(120),
  email: Email,
  password: Password,
  /** Name of the tenant. Default: the name of the trainer (RN04). */
  tenantName: z.string().trim().min(2).max(120).optional(),
  acceptedTermsVersion: z.string().min(1),
});
export type RegisterTrainerRequest = z.infer<typeof RegisterTrainerRequest>;

export const LoginRequest = z.object({
  email: Email,
  password: z.string().min(1).max(128),
});
export type LoginRequest = z.infer<typeof LoginRequest>;

export const TotpCode = z.string().regex(/^\d{6}$/, 'Código de 6 dígitos');

export const MfaVerifyRequest = z.object({
  /** Short-lived token returned by login when MFA is required. */
  mfaToken: z.string().min(1),
  code: TotpCode,
});
export type MfaVerifyRequest = z.infer<typeof MfaVerifyRequest>;

export const MembershipSummary = z.object({
  tenantId: uuid.nullable(),
  tenantName: z.string().nullable(),
  plan: Plan.nullable(),
  roleKey: z.string(),
  roleScope: RoleScope,
});
export type MembershipSummary = z.infer<typeof MembershipSummary>;

export const AuthUser = z.object({
  id: uuid,
  email: z.string(),
  name: z.string(),
  mfaEnabled: z.boolean(),
  memberships: z.array(MembershipSummary),
  /** Flattened permissions of the active membership (from `@personallife/authz`). */
  permissions: z.array(z.string()),
  /** Active tenant for this session. Null for platform admins outside an impersonation. */
  tenantId: uuid.nullable(),
});
export type AuthUser = z.infer<typeof AuthUser>;

/** Login succeeded, or MFA is required (`mfaRequired = true`). The refresh token travels in a cookie. */
export const LoginResponse = z.discriminatedUnion('mfaRequired', [
  z.object({
    mfaRequired: z.literal(false),
    accessToken: z.string(),
    /** Seconds until the access token expires (15 minutes). */
    expiresIn: z.number().int(),
    user: AuthUser,
  }),
  z.object({
    mfaRequired: z.literal(true),
    mfaToken: z.string(),
  }),
]);
export type LoginResponse = z.infer<typeof LoginResponse>;

export const TokenResponse = z.object({
  accessToken: z.string(),
  expiresIn: z.number().int(),
  user: AuthUser,
});
export type TokenResponse = z.infer<typeof TokenResponse>;

export const MfaSetupResponse = z.object({
  otpauthUrl: z.string(),
  secret: z.string(),
});
export type MfaSetupResponse = z.infer<typeof MfaSetupResponse>;

export const MfaEnableRequest = z.object({ code: TotpCode });
export type MfaEnableRequest = z.infer<typeof MfaEnableRequest>;

export const PasswordResetRequest = z.object({ email: Email });
export type PasswordResetRequest = z.infer<typeof PasswordResetRequest>;

export const PasswordResetConfirm = z.object({
  token: z.string().min(16),
  password: Password,
});
export type PasswordResetConfirm = z.infer<typeof PasswordResetConfirm>;

export const ChangePasswordRequest = z.object({
  currentPassword: z.string().min(1),
  newPassword: Password,
});
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequest>;

/** Claims of the access token (section 7.5). */
export const AccessTokenClaims = z.object({
  sub: uuid,
  tenantId: uuid.nullable(),
  roleIds: z.array(uuid),
  /** Present when a platform admin accesses a tenant with a recorded reason (RN05). */
  impersonation: z
    .object({ auditId: uuid, reason: z.string(), expiresAt: isoDateTime })
    .optional(),
  iat: z.number(),
  exp: z.number(),
  iss: z.string(),
  aud: z.string(),
});
export type AccessTokenClaims = z.infer<typeof AccessTokenClaims>;

export const JWT_AUDIENCE = {
  user: 'personallife:user',
  link: 'personallife:link',
  mfa: 'personallife:mfa',
} as const;
