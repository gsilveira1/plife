import { z } from 'zod';
import { uuid, isoDateTime } from './common.js';
import { Plan, RoleScope } from './enums.js';

export const Email = z
  .email()
  .max(254)
  .transform((v) => v.trim().toLowerCase());

/** Password policy for admins and trainers. */
export const Password = z.string().min(10, 'A senha deve ter pelo menos 10 caracteres').max(128);

/**
 * Patch 2, wave C (HITL decision 2026-10-18, not additive): the sign-up asks only for the name and the
 * e-mail. The person chooses the password on the confirmation page (`ConfirmRegistrationRequest`).
 * `acceptedTermsVersion` must be the current `PlatformConfig.termsVersion` (409 `TERMS_VERSION_MISMATCH`).
 */
export const RegisterTrainerRequest = z.object({
  name: z.string().trim().min(2).max(120),
  email: Email,
  /** Name of the tenant. Default: the name of the trainer (RN04). */
  tenantName: z.string().trim().min(2).max(120).optional(),
  /** Not additive (P2-S6): at most 32 characters. */
  acceptedTermsVersion: z.string().min(1).max(32),
});
export type RegisterTrainerRequest = z.infer<typeof RegisterTrainerRequest>;

/**
 * Patch 2 (review S8, architecture section 16.4): `POST /v1/auth/register` answers 202 with this body for a
 * new e-mail and for a known e-mail, after the same fixed floor. A new e-mail gets a confirmation e-mail.
 * A known e-mail gets a notice e-mail. The account exists only after the confirmation.
 * Not additive: before patch 2 the route answered 201 with `TokenResponse` (HITL decision 2026-10-18).
 */
export const RegisterAccepted = z.object({ status: z.literal('CONFIRMATION_SENT') });
export type RegisterAccepted = z.infer<typeof RegisterAccepted>;

/** The confirmation token of the e-mail link: base64url of 32 bytes (43 characters). */
export const RegistrationToken = z.string().min(16).max(256);

/**
 * Patch 2: `POST /v1/auth/register/confirm`. A valid token creates the tenant and the user, and the answer
 * is `TokenResponse` with the refresh cookie (the old answer of the register). A used, expired, or unknown
 * token gives 404 `REGISTRATION_TOKEN_INVALID`.
 * Not additive (wave C, P2-S4): the body also has the password that the person chooses on the page.
 */
export const ConfirmRegistrationRequest = z.object({
  token: RegistrationToken,
  password: Password,
});
export type ConfirmRegistrationRequest = z.infer<typeof ConfirmRegistrationRequest>;

/**
 * Additive (wave C, P2-S4): `POST /v1/auth/register/preview`. The confirmation page shows the e-mail of
 * the token before the person chooses the password. The route opens no session and changes nothing. A
 * used, expired, or unknown token gives 404 `REGISTRATION_TOKEN_INVALID`.
 */
export const RegistrationPreviewRequest = z.object({ token: RegistrationToken });
export type RegistrationPreviewRequest = z.infer<typeof RegistrationPreviewRequest>;

export const RegistrationPreview = z.object({ email: z.string() });
export type RegistrationPreview = z.infer<typeof RegistrationPreview>;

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
  impersonation: z.object({ auditId: uuid, reason: z.string(), expiresAt: isoDateTime }).optional(),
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
