import { z } from 'zod';
import { PriceCents } from './admin.js';
import { isoDateTime, uuid } from './common.js';
import { Plan } from './enums.js';

/**
 * State of the WhatsApp number of a tenant. Keep identical to the Prisma enum `WhatsappInstanceStatus`.
 * `banned`: WhatsApp refused the session (code 403). It can be a block of the number, but it is not proof.
 */
export const WHATSAPP_INSTANCE_STATUSES = [
  'created',
  'connecting',
  'connected',
  'disconnected',
  'banned',
] as const;
export const WhatsappInstanceStatus = z.enum(WHATSAPP_INSTANCE_STATUSES);
export type WhatsappInstanceStatus = z.infer<typeof WhatsappInstanceStatus>;

export const WHATSAPP_MESSAGE_STATUSES = ['queued', 'sent', 'delivered', 'read', 'failed'] as const;
export const WhatsappMessageStatus = z.enum(WHATSAPP_MESSAGE_STATUSES);
export type WhatsappMessageStatus = z.infer<typeof WhatsappMessageStatus>;

export const WhatsappPhoneNumber = z
  .string()
  .regex(/^[1-9]\d{9,14}$/, 'Must be an E.164 phone number without "+": 10 to 15 digits');
export type WhatsappPhoneNumber = z.infer<typeof WhatsappPhoneNumber>;

/**
 * Why a WhatsApp recipient is blocked. A recipient is eligible only when its phone belongs to a client of
 * the tenant (`NOT_IN_PORTFOLIO`), who is `ACTIVE` (`CLIENT_INACTIVE`) and not `OVERDUE` (`CLIENT_OVERDUE`).
 */
export const WHATSAPP_BLOCK_REASONS = [
  'NOT_IN_PORTFOLIO',
  'CLIENT_INACTIVE',
  'CLIENT_OVERDUE',
] as const;
export const WhatsappBlockReason = z.enum(WHATSAPP_BLOCK_REASONS);
export type WhatsappBlockReason = z.infer<typeof WhatsappBlockReason>;

/** Which platform plans include the WhatsApp integration by default. */
export const WhatsappByPlan = z.object({
  FREE: z.boolean(),
  START: z.boolean(),
  PRO: z.boolean(),
  STUDIO: z.boolean(),
});
export type WhatsappByPlan = z.infer<typeof WhatsappByPlan>;

/** Platform-level WhatsApp paid feature configuration (`GET /v1/admin/whatsapp/config`). */
export const WhatsappPlatformConfig = z.object({
  whatsappByPlan: WhatsappByPlan,
  whatsappPriceCents: PriceCents.nullable(),
});
export type WhatsappPlatformConfig = z.infer<typeof WhatsappPlatformConfig>;

/** Body of `PUT /v1/admin/whatsapp/config`. */
export const UpdateWhatsappPlatformConfigRequest = z.object({
  whatsappByPlan: WhatsappByPlan,
  whatsappPriceCents: PriceCents.nullable().optional(),
});
export type UpdateWhatsappPlatformConfigRequest = z.infer<
  typeof UpdateWhatsappPlatformConfigRequest
>;

/** Admin view of a tenant's WhatsApp entitlement and instance state (`GET /v1/admin/tenants/:id/whatsapp`). */
export const AdminTenantWhatsappConfig = z.object({
  tenantId: uuid,
  plan: Plan,
  planIncluded: z.boolean(),
  override: z.boolean().nullable(),
  enabled: z.boolean(),
  instanceId: uuid.nullable(),
  instanceStatus: WhatsappInstanceStatus.nullable(),
  phoneMasked: z.string().nullable(),
  updatedAt: isoDateTime.nullable(),
});
export type AdminTenantWhatsappConfig = z.infer<typeof AdminTenantWhatsappConfig>;

/** Body of `PUT /v1/admin/tenants/:id/whatsapp` (`enabled: null` resets to plan default). */
export const UpdateTenantWhatsappRequest = z.object({
  enabled: z.boolean().nullable(),
  reason: z.string().trim().min(3).max(500),
});
export type UpdateTenantWhatsappRequest = z.infer<typeof UpdateTenantWhatsappRequest>;

/** Tenant-facing WhatsApp status (`GET /v1/whatsapp/status`). */
export const TenantWhatsappStatus = z.object({
  enabled: z.boolean(),
  plan: Plan,
  planIncluded: z.boolean(),
  override: z.boolean().nullable(),
  priceCents: PriceCents.nullable(),
  /** The environment has the Evolution API settings. False: connect and send answer 503. */
  configured: z.boolean(),
  instanceId: uuid.nullable(),
  instanceStatus: WhatsappInstanceStatus.nullable(),
  phoneMasked: z.string().nullable(),
});
export type TenantWhatsappStatus = z.infer<typeof TenantWhatsappStatus>;

export const WhatsappConnectMethod = z.enum(['qrcode', 'pairing_code']);
export type WhatsappConnectMethod = z.infer<typeof WhatsappConnectMethod>;

/** Body of `POST /v1/whatsapp/instance/connect`. The method `pairing_code` needs the phone. */
export const ConnectWhatsappInstanceRequest = z
  .object({
    method: WhatsappConnectMethod,
    phone: WhatsappPhoneNumber.optional(),
  })
  .refine((value) => value.method !== 'pairing_code' || value.phone !== undefined, {
    path: ['phone'],
    message: 'Required for the method pairing_code',
  });
export type ConnectWhatsappInstanceRequest = z.infer<typeof ConnectWhatsappInstanceRequest>;

/**
 * Response of `POST /v1/whatsapp/instance/connect` and `GET /v1/whatsapp/instance/connection`.
 * WhatsApp changes the QR code every few seconds, so the page reads the connection again until the status
 * is `connected` or a final status (`disconnected`, `banned`).
 */
export const WhatsappConnectionDto = z.object({
  instanceId: uuid,
  status: WhatsappInstanceStatus,
  /** Content of the QR code to draw. Only in the status `connecting`. */
  qrCode: z.string().nullable(),
  /** Code of 8 characters that the trainer types in WhatsApp. Only for the method `pairing_code`. */
  pairingCode: z.string().nullable(),
});
export type WhatsappConnectionDto = z.infer<typeof WhatsappConnectionDto>;

export const WhatsappMessageKind = z.enum([
  'WORKOUT_REMINDER',
  'MAGIC_LINK',
  'EVALUATION_REMINDER',
  'CUSTOM',
]);
export type WhatsappMessageKind = z.infer<typeof WhatsappMessageKind>;

/** Body of `POST /v1/clients/:id/whatsapp/messages`. */
export const SendClientWhatsappMessageRequest = z.object({
  kind: WhatsappMessageKind.default('CUSTOM'),
  text: z.string().trim().min(1).max(4096).optional(),
  phone: WhatsappPhoneNumber.optional(),
  url: z.url({ protocol: /^https?$/ }).optional(),
});
export type SendClientWhatsappMessageRequest = z.infer<typeof SendClientWhatsappMessageRequest>;

/** Response of `POST /v1/clients/:id/whatsapp/messages`. */
export const SendClientWhatsappMessageResponse = z.object({
  /** The message id of WhatsApp (not a UUID). */
  messageId: z.string().min(1),
  status: WhatsappMessageStatus,
  to: WhatsappPhoneNumber,
  clientId: uuid,
  kind: WhatsappMessageKind,
  text: z.string(),
});
export type SendClientWhatsappMessageResponse = z.infer<typeof SendClientWhatsappMessageResponse>;
