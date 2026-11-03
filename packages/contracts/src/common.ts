import { z } from 'zod';

export const uuid = z.uuid();
export const isoDateTime = z.iso.datetime({ offset: true });
export const isoDate = z.iso.date();

/** Cursor pagination (section 7.4). */
export const CursorQuery = z.object({
  cursor: z.string().min(1).max(512).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type CursorQuery = z.infer<typeof CursorQuery>;

export const page = <T extends z.ZodTypeAny>(item: T) =>
  z.object({
    items: z.array(item),
    nextCursor: z.string().nullable(),
  });
export type Page<T> = { items: T[]; nextCursor: string | null };

/**
 * RFC 9457 Problem Details. Every API error uses this shape. The object is loose: the extension members
 * (for example `limit` and `plan` of `PLAN_LIMIT_REACHED`, `retryAfterSeconds` of `PIN_LOCKED`) survive a parse.
 */
export const ProblemDetails = z.looseObject({
  type: z.string().default('about:blank'),
  title: z.string(),
  status: z.number().int(),
  detail: z.string().optional(),
  instance: z.string().optional(),
  /** Machine-readable error code, for example `PIN_LOCKED` or `PLAN_LIMIT_REACHED`. */
  code: z.string().optional(),
  /** Field errors from Zod validation. */
  errors: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
  traceId: z.string().optional(),
});
export type ProblemDetails = z.infer<typeof ProblemDetails>;

/** Machine-readable error codes used in `ProblemDetails.code`. */
export const ErrorCode = z.enum([
  'VALIDATION_FAILED',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'VERSION_CONFLICT',
  'IDEMPOTENCY_KEY_REUSED',
  'MFA_REQUIRED',
  'MFA_INVALID',
  'CREDENTIALS_INVALID',
  /** Additive (wave 1): the user account is locked after 10 wrong passwords (429, `Retry-After`). */
  'ACCOUNT_LOCKED',
  'PIN_INVALID',
  'PIN_LOCKED',
  'PIN_NOT_SET',
  'LINK_INVALID',
  'LINK_REVOKED',
  'LINK_EXPIRED',
  'CONSENT_REQUIRED',
  'ANAMNESIS_ALREADY_SUBMITTED',
  'ANAMNESIS_EXPIRED',
  'ENTITLEMENT_DISABLED',
  'PLAN_LIMIT_REACHED',
  /** Additive (patch 1, RN36): the exercise already has 6 media items of this owner (409). */
  'MEDIA_LIMIT_REACHED',
  /** Additive (patch 1, section 15.3): the upload is larger than the free storage of the plan (409). */
  'STORAGE_QUOTA_EXCEEDED',
  /** Additive (patch 2, S8): the registration token is used, expired, or unknown (404). */
  'REGISTRATION_TOKEN_INVALID',
  /**
   * Additive (patch 2, wave C, P2-S6): `acceptedTermsVersion` of the sign-up is not the current terms
   * version of the platform (409). The PWA asks the person to load the page again.
   */
  'TERMS_VERSION_MISMATCH',
  /** Additive (patch 2, section 16.1): a client plan uses the service plan, so it cannot be deleted (409). */
  'SERVICE_PLAN_IN_USE',
  /** Additive (patch 2, section 16.1): the service plan is inactive, so it cannot go to a client (409). */
  'SERVICE_PLAN_INACTIVE',
  /** Additive (patch 2, section 16.3): the job is not in a state that allows the action (409). */
  'JOB_STATE_CONFLICT',
  /**
   * Additive (patch 2, section 16.3, slice `admin-jobs-panel`): the job runner is off (`JOBS_ENABLED=false`)
   * or the pg-boss schema is not installed, so the jobs panel cannot read or change the jobs (503).
   */
  'JOBS_DISABLED',
  /** Additive (patch 2): `MEDIA_ENABLED=false` (preview apps). The media routes answer 503. */
  'MEDIA_DISABLED',
  /** Additive (BotCenter WhatsApp): the tenant's plan/override does not include the paid WhatsApp feature (403). */
  'WHATSAPP_FEATURE_DISABLED',
  /** Additive (BotCenter WhatsApp): the tenant has not provisioned/connected a WhatsApp instance yet (409). */
  'WHATSAPP_INSTANCE_NOT_READY',
  /** Additive (BotCenter WhatsApp): the client does not have a valid E.164 phone number (422). */
  'WHATSAPP_CLIENT_PHONE_INVALID',
  /** Additive (BotCenter WhatsApp): BotCenter is not configured or upstream returned an error (503). */
  'WHATSAPP_UNAVAILABLE',
  /** Additive (BotCenter WhatsApp): the recipient is not in the tenant portfolio, is inactive or overdue (422). `extensions.reason` is a `WhatsappBlockReason`. */
  'WHATSAPP_RECIPIENT_BLOCKED',
  'SHEET_NOT_ACTIVE',
  'SHEET_READ_ONLY',
  'NO_ACTIVE_SHEET',
  'MODALITY_MODE_MISMATCH',
  'RATE_LIMITED',
  'INTERNAL',
]);
export type ErrorCode = z.infer<typeof ErrorCode>;

/** Header names used by the API. */
export const HEADERS = {
  idempotencyKey: 'Idempotency-Key',
  traceparent: 'traceparent',
  appVersion: 'X-App-Version',
} as const;

export const IdempotencyKey = z.string().min(8).max(128);

/** Optimistic concurrency (section 6.3): the client sends the version it read. */
export const Versioned = z.object({ version: z.number().int().min(1) });

export const Id = z.object({ id: uuid });
