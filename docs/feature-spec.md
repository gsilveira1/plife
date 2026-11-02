# Feature Specification: BotCenter WhatsApp Integration (Webhooks, Instance Management & Paid Configurable Outbound Messaging for Tenants)

## 1. Overview & Business Value
PersonalLife integrates with **BotCenter** (`http://localhost:13000` in local development) as its multi-tenant WhatsApp communication and conversational state machine hub.

Crucially, **WhatsApp integration via BotCenter is a configurable paid feature for tenants**:
- **Platform Admins** configure which platform plans (`FREE`, `START`, `PRO`, `STUDIO`) include WhatsApp BotCenter integration by default (`whatsappByPlan`), set the monthly add-on/feature price (`whatsappPriceCents`), and can explicitly override (enable/disable) WhatsApp per tenant with an audited reason (e.g., selling WhatsApp as a paid add-on to a `START` tenant or disabling for abuse).
- **Trainers / Tenant Owners** with the paid WhatsApp feature enabled can provision and connect their dedicated WhatsApp instance (`external_ref: "tenant_<tenantId>"`) via QR Code or Pairing Code, publish the `personallife-assistant` conversational bot state machine, and send active outbound WhatsApp messages (`POST /v1/clients/:id/whatsapp/messages` -> BotCenter `POST /v1/messages`) to their clients (workout reminders, magic link / portal access, evaluation reminders, or custom messages).
- **Webhook Reception & HMAC-SHA256 Verification**: PersonalLife receives real-time inbound events (`message.received`, `message.status`, `conversation.transitioned`, `instance.status`) and bot action callbacks (`workout-request`, `schedule-evaluation`) from BotCenter verified with strict HMAC-SHA256 signatures and 300-second replay protection.

---

## 2. Domain Boundaries & User Permissions

| Actor / Role | Permission | Capabilities |
| :--- | :--- | :--- |
| `PLATFORM_ADMIN` | `platform:config:manage` | Configure `whatsappByPlan` (`Record<Plan, boolean>`) and `whatsappPriceCents` (`PriceCents \| null`) via `PUT /v1/admin/config`. |
| `PLATFORM_ADMIN` | `platform:tenants:manage` | Override a specific tenant's WhatsApp feature entitlement (`PUT /v1/admin/tenants/:id/whatsapp` with `{ enabled: boolean \| null, reason }`), audited as `admin.tenant.whatsapp`. |
| `PLATFORM_ADMIN`, `PLATFORM_SUPPORT` | `platform:tenants:read` | Inspect `whatsappEnabled` (effective boolean) and `whatsappOverride` (`boolean \| null`) on tenant list and detail views. |
| `TENANT_OWNER`, `TRAINER` | `tenant:read` | View plan catalog (`GET /v1/platform/plans`) with `whatsappIncluded` per plan and `whatsappPriceCents`, and view tenant WhatsApp status (`GET /v1/whatsapp/status`). |
| `TENANT_OWNER` | `tenant:manage` | Provision and connect the tenant's BotCenter WhatsApp instance (`POST /v1/whatsapp/instance/connect`) and publish the `personallife-assistant` bot (`POST /v1/whatsapp/bot/publish`), gated by `whatsappEnabled === true`. |
| `TENANT_OWNER`, `TRAINER` | `client:write` | Send active outbound WhatsApp messages to a client (`POST /v1/clients/:id/whatsapp/messages`), gated by `whatsappEnabled === true` and tenant RLS. |
| BotCenter Webhook Caller | `@Public()` + HMAC-SHA256 | Deliver signed events to `POST /webhooks/botcenter` and bot callbacks to `POST /webhooks/botcenter/workout-request` and `POST /webhooks/botcenter/schedule-evaluation`. |

---

## 3. User Stories & Acceptance Criteria

### Part A: Webhook Registration, Event Reception & HMAC-SHA256 Verification

#### AC-1: Environment Configuration (`apps/api/.env` & `apps/api/src/config/app-config.ts`)
- `EnvSchema` in `apps/api/src/config/app-config.ts` validates:
  - `BOTCENTER_BASE_URL`: optional URL (`z.url({ protocol: /^https?$/ }).optional()`).
  - `BOTCENTER_API_KEY`: optional non-empty string (`z.string().min(1).optional()`).
  - `BOTCENTER_WEBHOOK_SECRET`: optional `whsec_...` secret (`z.string().regex(/^whsec_[A-Za-z0-9_-]{43}$/).optional()`).
  - `BOTCENTER_BOT_SIGNING_SECRET`: optional `whsec_...` secret (`z.string().regex(/^whsec_[A-Za-z0-9_-]{43}$/).optional()`).

#### AC-2: Raw Body Preservation & `verifyBotCenterWebhook`
- Express JSON body parser in `bootstrap.ts` preserves exact wire bytes on `request.rawBody`.
- Validates `Webhook-Signature`, `Webhook-Timestamp`, and `Webhook-Id` headers against `<timestamp>.<rawBody>` using HMAC-SHA256 and `crypto.timingSafeEqual`, enforcing a 300-second anti-replay window and supporting multi-signature secret rotation.

#### AC-3: `POST /webhooks/botcenter` & Bot Action Callbacks
- `POST /webhooks/botcenter` (and `/v1/webhooks/botcenter`) verifies `BOTCENTER_WEBHOOK_SECRET`, validates `BotCenterWebhookEvent`, deduplicates by `Webhook-Id` / `event.id`, and handles `message.received`, `message.status`, `conversation.transitioned` (detecting `handoff: true`), and `instance.status` (updating cached tenant instance status when `external_ref` matches `tenant_<tenantId>` or `trainer_<tenantId>`).
- `POST /webhooks/botcenter/workout-request` and `POST /webhooks/botcenter/schedule-evaluation` verify `BOTCENTER_BOT_SIGNING_SECRET` (or `BOTCENTER_WEBHOOK_SECRET` fallback), validate `BotCenterBotCallbackRequest`, and deduplicate by `Webhook-Id`.

---

### Part B: Paid Configurable Feature Governance (Platform & Tenant Level)

#### AC-4: Platform Configuration & Plan Catalog (`@personallife/contracts` & `/v1/admin/config`)
- `DEFAULT_WHATSAPP_BY_PLAN` in `@personallife/contracts` defines `{ FREE: false, START: false, PRO: true, STUDIO: true }`.
- `PlatformConfig` includes:
  - `whatsappByPlan`: `z.object({ FREE: z.boolean(), START: z.boolean(), PRO: z.boolean(), STUDIO: z.boolean() }).default({ ...DEFAULT_WHATSAPP_BY_PLAN })`
  - `whatsappPriceCents`: `PriceCents.nullable().default(null)` (monthly add-on price in BRL centavos when purchased outside or on top of a plan).
- `UpdatePlatformConfigRequest` accepts optional `whatsappByPlan` and `whatsappPriceCents` so existing callers remain backward-compatible and `PUT /v1/admin/config` persists them in `PlatformConfig.value`.
- `PlatformPlanCatalog` (`GET /v1/platform/plans`) includes:
  - `whatsappIncluded: z.boolean()` on each item in `plans`
  - `whatsappPriceCents: PriceCents.nullable()` at the catalog root
  - `tenantWhatsappEnabled: z.boolean()` indicating whether the current session's tenant has WhatsApp enabled (via plan or override).

#### AC-5: Per-Tenant WhatsApp Override (`PUT /v1/admin/tenants/:id/whatsapp`)
- `AdminTenant` and `AdminTenantDetail` include:
  - `whatsappEnabled: z.boolean()` — effective entitlement (`tenant.whatsappOverride ?? config.whatsappByPlan[tenant.plan]`).
  - `whatsappOverride: z.boolean().nullable()` — `null` (follows plan default), `true` (explicitly enabled by admin, e.g., paid add-on), or `false` (explicitly disabled by admin).
- `PUT /v1/admin/tenants/:id/whatsapp` (`platform:tenants:manage`) accepts `UpdateTenantWhatsappRequest` (`{ enabled: z.boolean().nullable(), reason: z.string().trim().min(3).max(500) }`), updates the tenant's WhatsApp override, writes an audit entry (`action: 'admin.tenant.whatsapp'`), and returns the updated `AdminTenant`.

---

### Part C: Tenant WhatsApp Instance Management & Outbound Messaging via BotCenter

#### AC-6: Error Codes & Entitlement Guarding
- `ErrorCode` in `@personallife/contracts` adds:
  - `WHATSAPP_FEATURE_DISABLED` (`403 Forbidden`): returned when a tenant whose effective `whatsappEnabled` is `false` attempts to connect an instance, publish a bot, or send a WhatsApp message.
  - `WHATSAPP_INSTANCE_NOT_READY` (`409 Conflict`): returned when a tenant attempts to publish a bot or send a message before provisioning/connecting a WhatsApp instance.
  - `WHATSAPP_CLIENT_PHONE_INVALID` (`422 Unprocessable Entity`): returned when the target client has no valid E.164 phone number and no valid phone override is provided.
  - `WHATSAPP_UNAVAILABLE` (`503 Service Unavailable`): returned when `BOTCENTER_BASE_URL` or `BOTCENTER_API_KEY` is not configured or BotCenter upstream returns an error.

#### AC-7: Tenant WhatsApp Status, Instance Connection & Bot Publishing (`/v1/whatsapp`)
- `GET /v1/whatsapp/status` (`tenant:read`):
  - Returns `TenantWhatsappStatus`:
    - `enabled: boolean` (effective status)
    - `plan: Plan`
    - `planIncluded: boolean`
    - `override: boolean | null`
    - `priceCents: number | null`
    - `botcenterConfigured: boolean`
    - `instanceId: string | null`
    - `externalRef: string` (`tenant_<tenantId>`)
    - `instanceStatus: BotCenterInstanceStatus | null`
    - `phoneMasked: string | null`
    - `botPublished: boolean`
    - `rateLimitPerMinute: number` (default `20`)
- `POST /v1/whatsapp/instance/connect` (`tenant:manage`):
  - Requires effective `whatsappEnabled === true` (throws `403 WHATSAPP_FEATURE_DISABLED` otherwise).
  - Accepts `ConnectWhatsappInstanceRequest`: `{ method: z.enum(['qrcode', 'pairing_code']).default('qrcode'), phone: BotCenterPhoneNumber.optional() }`.
  - If the tenant does not yet have an `instanceId`, calls BotCenter `POST /v1/instances` with `{ external_ref: "tenant_<tenantId>", consent_at: new Date().toISOString(), rate_limit_per_minute: 20 }`.
  - Calls BotCenter `POST /v1/instances/:instanceId/connect` with `{ method, phone }`.
  - Persists the tenant's instance metadata (`instanceId`, `instanceStatus: 'connecting'`) and audits `whatsapp.instance.connect`.
  - Returns `ConnectWhatsappInstanceResponse`: `{ instanceId, status, eventsUrl, pairingCode? }`.
- `POST /v1/whatsapp/bot/publish` (`tenant:manage`):
  - Requires effective `whatsappEnabled === true` (`403 WHATSAPP_FEATURE_DISABLED`) and a provisioned `instanceId` (`409 WHATSAPP_INSTANCE_NOT_READY`).
  - Publishes the PersonalLife conversational state machine (`PUT /v1/bots/personallife-assistant`) on BotCenter bound to `[instanceId]`, with webhook callbacks pointing to PersonalLife's `/webhooks/botcenter/workout-request` and `/webhooks/botcenter/schedule-evaluation`.
  - Marks `botPublished: true`, audits `whatsapp.bot.publish`, and returns `{ botId: 'personallife-assistant', instanceId, published: true }`.

#### AC-8: Active Outbound WhatsApp Messaging (`POST /v1/clients/:id/whatsapp/messages`)
- Requires `client:write` permission and effective `whatsappEnabled === true` (`403 WHATSAPP_FEATURE_DISABLED` if disabled).
- Requires a provisioned tenant WhatsApp instance (`409 WHATSAPP_INSTANCE_NOT_READY` if not configured).
- Verifies that client `:id` belongs to the current tenant (RLS; `404 NOT_FOUND` otherwise).
- Accepts `SendClientWhatsappMessageRequest`:
  - `kind`: `z.enum(['WORKOUT_REMINDER', 'MAGIC_LINK', 'EVALUATION_REMINDER', 'CUSTOM']).default('CUSTOM')`
  - `text`: `z.string().trim().min(1).max(4096).optional()` (required when `kind === 'CUSTOM'`; auto-generated with client name / portal link when omitted for template kinds)
  - `phone`: `BotCenterPhoneNumber.optional()` (optional override; otherwise normalizes `client.phone` by stripping non-digits and adding `55` country code if 10-11 digits, throwing `422 WHATSAPP_CLIENT_PHONE_INVALID` if invalid/missing).
- Sends `POST ${BOTCENTER_BASE_URL}/v1/messages` with:
  - `Authorization: Bearer ${BOTCENTER_API_KEY}`
  - `Idempotency-Key` (from request header or generated UUID)
  - Body `{ instance_id: tenantInstanceId, to: normalizedPhone, type: 'text', text: resolvedText }`
- Records an audit entry (`action: 'whatsapp.message.send'`, `targetId: client.id`) and returns `SendClientWhatsappMessageResponse` (`201 Created`):
  - `{ messageId: uuid, status: BotCenterMessageStatus, to: BotCenterPhoneNumber, clientId: uuid, kind, text }`.

---

### Part D: Frontend User Journeys (`apps/web`)

#### AC-9: Admin Console (`/admin/config` & `/admin/tenants`)
- `ConfigPage.tsx`:
  - Displays a **WhatsApp (BotCenter)** configuration section where `PLATFORM_ADMIN` can toggle which plans include WhatsApp by default (`FREE`, `START`, `PRO`, `STUDIO`) and set the monthly add-on price (`whatsappPriceCents` in R$).
- `TenantsPage.tsx`:
  - Displays a WhatsApp badge (`Ativo` / `Inativo`) per tenant and inside the Tenant Detail modal allows enabling/disabling/resetting the tenant's WhatsApp override (`PUT /v1/admin/tenants/:id/whatsapp`) with a required justification reason.

#### AC-10: Trainer Account, Plan Catalog & Client Detail (`/app/account/plans`, `/app/account/whatsapp`, `/app/clients/:id`)
- `PlatformPlansPage.tsx` (`/app/account/plans`):
  - Shows whether each plan includes **WhatsApp BotCenter** (`whatsappIncluded`) and displays the monthly add-on price (`whatsappPriceCents`) if configured.
- `AccountPage.tsx` & `WhatsappSettingsPage.tsx` (`/app/account/whatsapp`):
  - Linked from `/app/account` ("WhatsApp BotCenter").
  - Displays the tenant's current WhatsApp feature status (`enabled`, plan inclusion vs override, add-on price).
  - If `enabled === false`, renders a clear paid-feature upgrade banner with a CTA to `/app/account/plans`.
  - If `enabled === true`, allows the trainer/owner to connect their WhatsApp instance (QR Code or Pairing Code with `eventsUrl`) and publish the `personallife-assistant` bot.
- `LinkPinTab.tsx` (in `/app/clients/:id`):
  - In addition to the existing `wa.me` external link, provides an **Enviar via BotCenter (WhatsApp Oficial)** section where the trainer can send a Workout Reminder, Portal Magic Link, or Custom Message directly through the API (`POST /v1/clients/:id/whatsapp/messages`) when the paid feature is enabled (or shows a badge/link to activate the paid WhatsApp feature if disabled).

---

## 4. Success Criteria
1. All Zod schemas in `@personallife/contracts` compile cleanly and are exported for both `apps/api` and `apps/web`.
2. Unit and integration tests cover:
   - Platform config `whatsappByPlan` and `whatsappPriceCents` persistence and plan catalog exposure.
   - Admin per-tenant WhatsApp override (`PUT /v1/admin/tenants/:id/whatsapp`) and effective `whatsappEnabled` calculation.
   - `403 WHATSAPP_FEATURE_DISABLED` enforcement when a tenant on a non-included plan (without override) tries to connect an instance, publish a bot, or send a WhatsApp message.
   - Successful instance provisioning (`POST /v1/whatsapp/instance/connect`), bot publishing (`POST /v1/whatsapp/bot/publish`), and outbound client WhatsApp messaging (`POST /v1/clients/:id/whatsapp/messages`) with mocked/live BotCenter HTTP calls.
   - Existing webhook HMAC-SHA256 verification and deduplication tests continue passing with zero regressions.
