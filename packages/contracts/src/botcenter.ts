import { z } from 'zod';
import { PriceCents } from './admin.js';
import { isoDateTime, uuid } from './common.js';
import { Plan } from './enums.js';

/** Header with the HMAC-SHA256 signature: `v1=<hex>`. Multiple values may be space- or comma-separated. */
export const BOTCENTER_SIGNATURE_HEADER = 'Webhook-Signature';
/** Header with the Unix timestamp in seconds when the signature was generated. */
export const BOTCENTER_TIMESTAMP_HEADER = 'Webhook-Timestamp';
/** Header with the unique delivery/event UUID. Identical across retries for idempotency. */
export const BOTCENTER_ID_HEADER = 'Webhook-Id';
/** Default anti-replay window in seconds (5 minutes). */
export const BOTCENTER_TOLERANCE_SECONDS = 300;

/** BotCenter webhook/bot signing secret format (`whsec_` + 43 base64url chars). */
export const BotCenterWebhookSecret = z
  .string()
  .regex(/^whsec_[A-Za-z0-9_-]{43}$/, 'Must be a valid BotCenter whsec_ secret');
export type BotCenterWebhookSecret = z.infer<typeof BotCenterWebhookSecret>;

/** Event types delivered by BotCenter `/v1/webhooks`. */
export const BOTCENTER_EVENT_TYPES = [
  'message.received',
  'message.status',
  'conversation.transitioned',
  'instance.status',
] as const;
export const BotCenterEventType = z.enum(BOTCENTER_EVENT_TYPES);
export type BotCenterEventType = z.infer<typeof BotCenterEventType>;

export const BOTCENTER_INBOUND_MESSAGE_TYPES = [
  'text',
  'media',
  'button_reply',
  'list_reply',
  'unsupported',
] as const;
export const BotCenterInboundMessageType = z.enum(BOTCENTER_INBOUND_MESSAGE_TYPES);
export type BotCenterInboundMessageType = z.infer<typeof BotCenterInboundMessageType>;

export const BOTCENTER_MESSAGE_STATUSES = [
  'queued',
  'sent',
  'delivered',
  'read',
  'failed',
] as const;
export const BotCenterMessageStatus = z.enum(BOTCENTER_MESSAGE_STATUSES);
export type BotCenterMessageStatus = z.infer<typeof BotCenterMessageStatus>;

export const BOTCENTER_TRANSITION_TRIGGERS = ['inbound', 'timeout', 'handoff_release'] as const;
export const BotCenterTransitionTrigger = z.enum(BOTCENTER_TRANSITION_TRIGGERS);
export type BotCenterTransitionTrigger = z.infer<typeof BotCenterTransitionTrigger>;

export const BOTCENTER_INSTANCE_STATUSES = [
  'created',
  'connecting',
  'connected',
  'disconnected',
  'banned',
] as const;
export const BotCenterInstanceStatus = z.enum(BOTCENTER_INSTANCE_STATUSES);
export type BotCenterInstanceStatus = z.infer<typeof BotCenterInstanceStatus>;

export const BotCenterPhoneNumber = z
  .string()
  .regex(/^[1-9]\d{9,14}$/, 'Must be an E.164 phone number without "+": 10 to 15 digits');
export type BotCenterPhoneNumber = z.infer<typeof BotCenterPhoneNumber>;

export const BotCenterMaskedPhone = z.string().regex(/^\d{2,6}\*+\d{2,4}$/);
export type BotCenterMaskedPhone = z.infer<typeof BotCenterMaskedPhone>;

export const BotCenterExternalRef = z.string().min(1).max(128);
export type BotCenterExternalRef = z.infer<typeof BotCenterExternalRef>;

export const BotCenterInboundMedia = z.object({
  media_id: uuid,
  mime_type: z.string().min(1).max(127),
  url: z.url({ protocol: /^https?$/ }),
  expires_at: isoDateTime,
});
export type BotCenterInboundMedia = z.infer<typeof BotCenterInboundMedia>;

const instanceShape = {
  instance_id: uuid,
  external_ref: BotCenterExternalRef,
};

export const BotCenterMessageReceivedData = z.object({
  ...instanceShape,
  message_id: uuid,
  from: BotCenterPhoneNumber,
  type: BotCenterInboundMessageType,
  text: z.string().optional(),
  button_id: z.string().optional(),
  list_row_id: z.string().optional(),
  media: BotCenterInboundMedia.optional(),
  conversation_id: uuid.optional(),
});
export type BotCenterMessageReceivedData = z.infer<typeof BotCenterMessageReceivedData>;

export const BotCenterMessageStatusData = z.object({
  ...instanceShape,
  message_id: uuid,
  status: BotCenterMessageStatus,
  failure_reason: z.string().nullable(),
});
export type BotCenterMessageStatusData = z.infer<typeof BotCenterMessageStatusData>;

export const BotCenterConversationTransitionedData = z.object({
  ...instanceShape,
  conversation_id: uuid,
  contact: BotCenterPhoneNumber,
  bot_id: z.string().min(1).max(63),
  bot_version: z.number().int().min(1),
  from_state: z.string().min(1).max(64).nullable(),
  to_state: z.string().min(1).max(64),
  trigger: BotCenterTransitionTrigger,
  handoff: z.boolean(),
});
export type BotCenterConversationTransitionedData = z.infer<
  typeof BotCenterConversationTransitionedData
>;

export const BotCenterInstanceStatusData = z.object({
  ...instanceShape,
  status: BotCenterInstanceStatus,
  previous_status: BotCenterInstanceStatus.optional(),
  phone_masked: BotCenterMaskedPhone.nullable(),
});
export type BotCenterInstanceStatusData = z.infer<typeof BotCenterInstanceStatusData>;

export const BotCenterWebhookEvent = z.discriminatedUnion('type', [
  z.object({
    id: uuid,
    type: z.literal('message.received'),
    created_at: isoDateTime,
    data: BotCenterMessageReceivedData,
  }),
  z.object({
    id: uuid,
    type: z.literal('message.status'),
    created_at: isoDateTime,
    data: BotCenterMessageStatusData,
  }),
  z.object({
    id: uuid,
    type: z.literal('conversation.transitioned'),
    created_at: isoDateTime,
    data: BotCenterConversationTransitionedData,
  }),
  z.object({
    id: uuid,
    type: z.literal('instance.status'),
    created_at: isoDateTime,
    data: BotCenterInstanceStatusData,
  }),
]);
export type BotCenterWebhookEvent = z.infer<typeof BotCenterWebhookEvent>;

/**
 * Object-typed schema wrapper around `BotCenterWebhookEvent` for `createZodDto` class inheritance
 * and OpenAPI 3.0 schema generation while enforcing the full discriminated union validation.
 */
export const BotCenterWebhookEventEnvelope = z
  .object({
    id: uuid,
    type: BotCenterEventType,
    created_at: isoDateTime,
    data: z.record(z.string(), z.unknown()),
  })
  .superRefine((value, ctx) => {
    const parsed = BotCenterWebhookEvent.safeParse(value);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        ctx.addIssue({
          code: 'custom',
          path: issue.path,
          message: issue.message,
        });
      }
    }
  });
export type BotCenterWebhookEventEnvelope = z.infer<typeof BotCenterWebhookEventEnvelope>;

export const BotCenterWebhookAckResponse = z.object({
  received: z.literal(true),
  eventId: uuid,
  type: BotCenterEventType,
  deduplicated: z.boolean(),
  handoff: z.boolean().optional(),
});
export type BotCenterWebhookAckResponse = z.infer<typeof BotCenterWebhookAckResponse>;

/** Payload sent by BotCenter `call_webhook` action on bot state transitions. */
export const BotCenterBotCallbackRequest = z.object({
  conversation_id: uuid,
  instance_id: uuid,
  external_ref: BotCenterExternalRef,
  contact: BotCenterPhoneNumber,
  bot_id: z.string().min(1).max(63),
  bot_version: z.number().int().min(1),
  state: z.string().min(1).max(64),
  variables: z.record(z.string(), z.string()).default({}),
});
export type BotCenterBotCallbackRequest = z.infer<typeof BotCenterBotCallbackRequest>;

export const BOTCENTER_BOT_ACTIONS = ['workout-request', 'schedule-evaluation'] as const;
export const BotCenterBotAction = z.enum(BOTCENTER_BOT_ACTIONS);
export type BotCenterBotAction = z.infer<typeof BotCenterBotAction>;

/**
 * Why a WhatsApp recipient (tenant send or bot contact) is blocked. A recipient is eligible only when
 * its phone belongs to a client of the tenant (`NOT_IN_PORTFOLIO`), who is `ACTIVE`
 * (`CLIENT_INACTIVE`) and not `OVERDUE` (`CLIENT_OVERDUE`).
 */
export const WHATSAPP_BLOCK_REASONS = [
  'NOT_IN_PORTFOLIO',
  'CLIENT_INACTIVE',
  'CLIENT_OVERDUE',
] as const;
export const WhatsappBlockReason = z.enum(WHATSAPP_BLOCK_REASONS);
export type WhatsappBlockReason = z.infer<typeof WhatsappBlockReason>;

/** Why a bot callback was acknowledged but not acted on. */
export const BotCenterIgnoredReason = z.enum(['BOT_DISABLED', ...WHATSAPP_BLOCK_REASONS]);
export type BotCenterIgnoredReason = z.infer<typeof BotCenterIgnoredReason>;

export const BotCenterBotCallbackAckResponse = z.object({
  received: z.literal(true),
  action: BotCenterBotAction,
  conversationId: uuid,
  deduplicated: z.boolean(),
  /** Present when the callback was acknowledged but ignored (bot disabled or contact blocked). */
  ignored: BotCenterIgnoredReason.optional(),
});
export type BotCenterBotCallbackAckResponse = z.infer<typeof BotCenterBotCallbackAckResponse>;

/**
 * Body BotCenter POSTs to `/v1/webhooks/botcenter/eligibility` for the bot `external` condition.
 * Same identity fields as the callback; `state`, `variables` and `message` are accepted but unused.
 */
export const BotCenterEligibilityRequest = BotCenterBotCallbackRequest.pick({
  conversation_id: true,
  instance_id: true,
  external_ref: true,
  contact: true,
}).extend({
  state: z.string().optional(),
  variables: z.record(z.string(), z.string()).optional(),
  message: z.unknown().optional(),
});
export type BotCenterEligibilityRequest = z.infer<typeof BotCenterEligibilityRequest>;

/** Response read by the bot at JSON pointer `/eligible`. Fail closed: only `true` lets the bot answer. */
export const BotCenterEligibilityResponse = z.object({
  eligible: z.boolean(),
  reason: z.enum(['BOT_DISABLED', ...WHATSAPP_BLOCK_REASONS]).nullable(),
});
export type BotCenterEligibilityResponse = z.infer<typeof BotCenterEligibilityResponse>;

/** Which platform plans include WhatsApp BotCenter integration by default. */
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
  externalRef: z.string(),
  instanceStatus: BotCenterInstanceStatus.nullable(),
  phoneMasked: z.string().nullable(),
  botPublished: z.boolean(),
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
  botcenterConfigured: z.boolean(),
  instanceId: uuid.nullable(),
  externalRef: z.string(),
  instanceStatus: BotCenterInstanceStatus.nullable(),
  phoneMasked: z.string().nullable(),
  /** The conversational state machine (bot) is active for this tenant. Toggled by `PUT /v1/whatsapp/bot`. */
  botPublished: z.boolean(),
  rateLimitPerMinute: z.number().int().min(1),
});
export type TenantWhatsappStatus = z.infer<typeof TenantWhatsappStatus>;

export const WhatsappConnectMethod = z.enum(['qrcode', 'pairing_code']);
export type WhatsappConnectMethod = z.infer<typeof WhatsappConnectMethod>;

/** Body of `POST /v1/whatsapp/instance/connect`. */
export const ConnectWhatsappInstanceRequest = z.object({
  method: WhatsappConnectMethod.default('qrcode'),
  phone: BotCenterPhoneNumber.optional(),
});
export type ConnectWhatsappInstanceRequest = z.infer<typeof ConnectWhatsappInstanceRequest>;

/** Response of `POST /v1/whatsapp/instance/connect`. */
export const ConnectWhatsappInstanceResponse = z.object({
  instanceId: uuid,
  status: BotCenterInstanceStatus,
  eventsUrl: z.string().nullable(),
  pairingCode: z.string().nullable(),
});
export type ConnectWhatsappInstanceResponse = z.infer<typeof ConnectWhatsappInstanceResponse>;

/** Response of `POST /v1/whatsapp/bot/publish`. */
export const PublishWhatsappBotResponse = z.object({
  botId: z.string(),
  instanceId: uuid,
  published: z.boolean(),
});
export type PublishWhatsappBotResponse = z.infer<typeof PublishWhatsappBotResponse>;

/** Body of `PUT /v1/whatsapp/bot`: activates (publishes) or deactivates the tenant bot. */
export const SetWhatsappBotRequest = z.object({ enabled: z.boolean() });
export type SetWhatsappBotRequest = z.infer<typeof SetWhatsappBotRequest>;

/** Response of `PUT /v1/whatsapp/bot`. `published` mirrors the resulting `enabled`. */
export const SetWhatsappBotResponse = z.object({
  botId: z.string(),
  instanceId: uuid,
  enabled: z.boolean(),
});
export type SetWhatsappBotResponse = z.infer<typeof SetWhatsappBotResponse>;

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
  phone: BotCenterPhoneNumber.optional(),
  url: z.url({ protocol: /^https?$/ }).optional(),
});
export type SendClientWhatsappMessageRequest = z.infer<typeof SendClientWhatsappMessageRequest>;

/** Response of `POST /v1/clients/:id/whatsapp/messages`. */
export const SendClientWhatsappMessageResponse = z.object({
  messageId: uuid,
  status: BotCenterMessageStatus,
  to: BotCenterPhoneNumber,
  clientId: uuid,
  kind: WhatsappMessageKind,
  text: z.string(),
});
export type SendClientWhatsappMessageResponse = z.infer<typeof SendClientWhatsappMessageResponse>;
