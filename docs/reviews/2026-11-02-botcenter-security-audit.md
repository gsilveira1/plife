> Historical record. The `whatsapp` module replaced the BotCenter code on 2026-12-19 (`docs/whatsapp-evolution.md`).

# Security & Accessibility Audit Report — BotCenter Paid Configurable Tenant WhatsApp Integration

- **Date:** 2026-11-02
- **Auditor:** Security Reviewer Agent (`feature-development-swarm`)
- **Feature:** BotCenter Paid Configurable Tenant WhatsApp Integration
- **Verdict:** **PASS (0 Critical / 0 High / 0 Medium / 2 Low / Informational Observations)**

---

## 1. Executive Summary

A full Zero-Trust, OWASP Top 10 (2021/2025), Secret Isolation, Audit Logging, and WCAG 2.1 AA Accessibility review was conducted across `@personallife/contracts`, `@personallife/api`, and `@personallife/web` for the **BotCenter Paid Configurable Tenant WhatsApp Integration**.

All endpoints, webhook handlers, DTO schemas, multi-tenant boundaries, secret management rules, and frontend components meet the security and accessibility requirements of the PersonalLife platform.

---

## 2. Authentication, RBAC & Zero-Trust Tenant Isolation

### 2.1 Endpoint Authorization Matrix

| Route                                             | Controller                    | Guard / Decorator                               | Required Permission / Auth     | Tenant Isolation                                                                                                             | Status |
| ------------------------------------------------- | ----------------------------- | ----------------------------------------------- | ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- | ------ |
| `GET /v1/admin/whatsapp/config`                   | `AdminWhatsappController`     | `@RequirePermission('platform:config:manage')`  | Platform Admin                 | Platform-scoped (`platform_config` key `whatsapp:config`)                                                                    | PASS   |
| `PUT /v1/admin/whatsapp/config`                   | `AdminWhatsappController`     | `@RequirePermission('platform:config:manage')`  | Platform Admin                 | Platform-scoped (`platform_config` key `whatsapp:config`)                                                                    | PASS   |
| `GET /v1/admin/tenants/:id/whatsapp`              | `AdminWhatsappController`     | `@RequirePermission('platform:tenants:read')`   | Platform Admin / Support       | Validated `:id` via `ParseUUIDPipe` + `tenant.findUnique`                                                                    | PASS   |
| `PUT /v1/admin/tenants/:id/whatsapp`              | `AdminWhatsappController`     | `@RequirePermission('platform:tenants:manage')` | Platform Admin                 | Validated `:id` via `ParseUUIDPipe` + `tenant.findUnique`                                                                    | PASS   |
| `GET /v1/whatsapp/status`                         | `BotCenterWhatsappController` | `@RequirePermission('tenant:read')`             | Tenant Member                  | Derived strictly from JWT `tenantOf(user)`                                                                                   | PASS   |
| `POST /v1/whatsapp/instance/connect`              | `BotCenterWhatsappController` | `@RequirePermission('tenant:manage')`           | Tenant Owner / Admin           | Derived strictly from JWT `tenantOf(user)`; `external_ref = tenant_<tenantId>`                                               | PASS   |
| `POST /v1/whatsapp/bot/publish`                   | `BotCenterWhatsappController` | `@RequirePermission('tenant:manage')`           | Tenant Owner / Admin           | Derived strictly from JWT `tenantOf(user)` & tenant's provisioned `instanceId`                                               | PASS   |
| `POST /v1/clients/:id/whatsapp/messages`          | `BotCenterWhatsappController` | `@RequirePermission('client:write')`            | Trainer / Tenant Admin         | `this.prisma.forTenant(tenantId)` RLS + trainer ownership check (`client:read:tenant` or `client.trainerId === user.userId`) | PASS   |
| `POST /v1/webhooks/botcenter`                     | `BotCenterWebhooksController` | `@Public()` + HMAC-SHA256                       | `BOTCENTER_WEBHOOK_SECRET`     | `external_ref` regex `^(?:tenant\|trainer)_<uuid>$`                                                                          | PASS   |
| `POST /v1/webhooks/botcenter/workout-request`     | `BotCenterWebhooksController` | `@Public()` + HMAC-SHA256                       | `BOTCENTER_BOT_SIGNING_SECRET` | Validated payload `external_ref` & `instance_id`                                                                             | PASS   |
| `POST /v1/webhooks/botcenter/schedule-evaluation` | `BotCenterWebhooksController` | `@Public()` + HMAC-SHA256                       | `BOTCENTER_BOT_SIGNING_SECRET` | Validated payload `external_ref` & `instance_id`                                                                             | PASS   |

### 2.2 Zero-Trust Tenant & Trainer Isolation Findings

- **No Cross-Tenant IDOR:** None of the tenant routes (`/v1/whatsapp/*` or `/v1/clients/:id/whatsapp/messages`) accept `tenantId` or `instanceId` from the request body or query string. The tenant identity is always extracted from the authenticated principal via `tenantOf(user)`, and the BotCenter `external_ref` is deterministically computed as `tenant_${tenantId}`.
- **Database Row-Level Security (RLS) & Object-Level Authorization:** In `BotCenterWhatsappService.sendClientMessage`, the client lookup uses `this.prisma.forTenant(tenantId).client.findFirst({ where: { id: clientId, deletedAt: null } })` and explicitly verifies trainer ownership (`!hasPermission(user.permissions, 'client:read:tenant') && client.trainerId !== user.userId`), returning `404 NotFoundError` to prevent existence enumeration across trainers in a studio.
- **Paid Entitlement Enforcement:** `connectInstance`, `publishBot`, and `sendClientMessage` all verify `status.enabled` (combining per-tenant admin override `override !== null ? override : planIncluded`) before invoking `BotCenterClientService`. Unauthorized tenants receive `403 WHATSAPP_FEATURE_DISABLED`.

---

## 3. Input Validation & Injection Prevention (Zod Contracts)

All incoming payloads and parameters are strictly validated at the controller boundary via `ZodValidationPipe` and `ParseUUIDPipe`:

- **`BotCenterPhoneNumber`**: Enforces strict E.164 digits without `+` (`/^[1-9]\d{9,14}$/`), preventing command/header/path injection when forwarding phone numbers to BotCenter.
- **`ConnectWhatsappInstanceRequest`**: Constrains `method` to `z.enum(['qrcode', 'pairing_code'])` and optional `phone` to `BotCenterPhoneNumber`.
- **`SendClientWhatsappMessageRequest`**: Constrains `kind` to `z.enum(['WORKOUT_REMINDER', 'MAGIC_LINK', 'EVALUATION_REMINDER', 'CUSTOM'])`, `text` to `z.string().trim().min(1).max(4096)`, `phone` to `BotCenterPhoneNumber`, and `url` to `z.url({ protocol: /^https?$/ })` (blocking `javascript:` and `data:` URIs).
- **`UpdateTenantWhatsappRequest`**: Enforces `enabled: z.boolean().nullable()` and mandatory audit justification `reason: z.string().trim().min(3).max(500)`.
- **`UpdateWhatsappPlatformConfigRequest`**: Enforces boolean flags per `Plan` (`FREE`, `START`, `PRO`, `STUDIO`) and `PriceCents` (`z.number().int().min(0).max(10_000_000)`).
- **`BotCenterWebhookEventEnvelope` & `BotCenterBotCallbackRequest`**: Validates discriminated union schemas (`message.received`, `message.status`, `conversation.transitioned`, `instance.status`), UUIDs, bounded strings, and HTTPS media URLs before processing.

---

## 4. Webhook Cryptographic Verification & Anti-Replay

- **Constant-Time HMAC-SHA256 Verification (`botcenter-signature.ts`)**:
  - Computes `HMAC-SHA256(secret, "${timestampSeconds}.${rawBody}")` over the unparsed `request.rawBody` buffer.
  - Compares candidate `v1=<hex>` digests using `crypto.timingSafeEqual` with prior byte-length verification, preventing timing side-channel attacks.
  - Supports space- or comma-separated `v1=` signatures for zero-downtime 24h secret rotation.
- **Replay & DoS Protection (`botcenter-webhooks.service.ts`)**:
  - Enforces a 300-second (`BOTCENTER_TOLERANCE_SECONDS`) timestamp window (`Math.abs(nowSeconds - timestampSeconds) <= 300`).
  - Deduplicates deliveries over a 24-hour TTL (`DEDUPE_TTL_MS`) with a bounded LRU-like eviction cap (`MAX_DEDUPE_ENTRIES = 10_000` and `MAX_RECENT_RECORDS = 500`) to prevent memory exhaustion under flood attacks.

---

## 5. Secret Isolation & Audit Logging

### 5.1 Secret Isolation

- **`BOTCENTER_API_KEY`**, **`BOTCENTER_WEBHOOK_SECRET`**, and **`BOTCENTER_BOT_SIGNING_SECRET`** are validated at startup in `apps/api/src/config/app-config.ts` (`EnvSchema`) and injected solely into server-side NestJS services (`BotCenterClientService`, `BotCenterWebhooksService`).
- **`TenantWhatsappStatus`** exposes only a boolean `botcenterConfigured: boolean` to the frontend PWA—never the API key, base URL credentials, or signing secrets.
- **`publishPersonalLifeBot`** discards or keeps `signingSecret` internal on the server; `PublishWhatsappBotResponse` returns only `{ botId, instanceId, published }`.
- Upstream error logging in `BotCenterClientService.requestJson` logs only `url`, `operation`, `status`, and truncated response body (`text.slice(0, 200)`), never request headers containing `Authorization: Bearer ${apiKey}`.

### 5.2 Audit Trail Completeness

All state-changing and sensitive read operations record immutable audit entries via `AuditService` or `@Audited`:

- `admin.whatsapp.config.read` (`@Audited` on `GET /v1/admin/whatsapp/config`)
- `admin.whatsapp.config.change` (records `previous -> next` JSON diff on `PUT /v1/admin/whatsapp/config`)
- `admin.tenant.whatsapp.read` (`@Audited` on `GET /v1/admin/tenants/:id/whatsapp`)
- `admin.tenant.whatsapp` (records mandatory admin `reason` on `PUT /v1/admin/tenants/:id/whatsapp`)
- `whatsapp.instance.connect` (records connection `method` and `instanceId` on `POST /v1/whatsapp/instance/connect`)
- `whatsapp.bot.publish` (records `botId` and `instanceId` on `POST /v1/whatsapp/bot/publish`)
- `whatsapp.message.send` (records `clientId` and `kind` on `POST /v1/clients/:id/whatsapp/messages` without leaking message body PII into audit logs)

---

## 6. OWASP Top 10Checklist

| OWASP Category                                    | Assessment                                                                                                                                                       | Finding  |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| **A01: Broken Access Control**                    | `@RequirePermission` on all 8 admin/tenant routes; JWT `tenantId` + RLS + trainer ownership check on client messaging.                                           | **PASS** |
| **A02: Cryptographic Failures**                   | `timingSafeEqual` HMAC-SHA256 over `<timestamp>.<rawBody>`; secrets isolated to backend env config.                                                              | **PASS** |
| **A03: Injection**                                | Strict Zod schemas (`BotCenterPhoneNumber`, `uuid`, `z.url({ protocol: /^https?$/ })`); parameterized Prisma queries; `encodeURIComponent` on `wa.me` share URL. | **PASS** |
| **A04: Insecure Design**                          | Paid plan entitlement + admin override enforced server-side before any upstream BotCenter call; anti-replay window + bounded idempotency map.                    | **PASS** |
| **A05: Security Misconfiguration**                | Graceful `503 WHATSAPP_UNAVAILABLE` when `BOTCENTER_BASE_URL` or `BOTCENTER_API_KEY` is unset; RFC 9457 Problem Details error responses.                         | **PASS** |
| **A07: Identification & Authentication Failures** | Webhook endpoints reject missing/expired/invalid signatures with `401 UNAUTHENTICATED`.                                                                          | **PASS** |
| **A08: Software & Data Integrity Failures**       | Webhook state updates (`syncInstanceStatusFromWebhook`) only accept authenticated BotCenter events matching `^(?:tenant\|trainer)_<uuid>$`.                      | **PASS** |
| **A09: Security Logging & Monitoring Failures**   | Structured Pino logs with alert tags (`botcenter.message_failed`, `botcenter.conversation_handoff`, `botcenter.instance_disconnected`) and full audit trail.     | **PASS** |
| **A10: Server-Side Request Forgery (SSRF)**       | `BotCenterClientService` only targets the operator-configured `BOTCENTER_BASE_URL` with validated `instanceId` / `PERSONAL_LIFE_BOT_ID` paths.                   | **PASS** |

---

## 7. WCAG 2.1 AA Accessibility & Design Token Compliance

Audited `WhatsappSettingsPage.tsx`, `ConfigPage.tsx`, `TenantsPage.tsx`, and `LinkPinTab.tsx`:

1. **Semantic HTML & Landmark Structure**:
   - Every section uses `<section aria-labelledby="...">` linked to a matching `<h2 id="...">` heading (`whatsapp-entitlement-title`, `whatsapp-paid-banner-title`, `whatsapp-instance-title`, `whatsapp-bot-title`, `whatsapp-config-title`, `whatsapp-botcenter-title`).
   - Key-value metadata uses semantic `<dl>`, `<dt>`, and `<dd>` lists.
   - Multi-checkbox and multi-input groups in `ConfigPage.tsx` use `<fieldset>` and `<legend>`.
2. **Design System HSL Tokens (No Hardcoded Hex/RGB)**:
   - All components exclusively use semantic Tailwind theme tokens (`bg-surface-raised`, `text-text`, `text-text-muted`, `border-border`, `bg-primary-soft`, `text-primary-soft-fg`, `bg-primary`, `text-primary-fg`, `bg-danger-soft`, `text-danger-soft-fg`), preserving >= 4.5:1 AA contrast in both light and dark themes.
3. **Keyboard Navigation, Focus Management & Touch Targets**:
   - Forms in `ConfigPage.tsx` and `TenantsPage.tsx` use `useFocusFirstInvalid(submit.fieldErrors)` to move keyboard focus to the first invalid input on validation failure.
   - Interactive controls (`Button`, `Input`, `Select`, `TextArea`, and the upgrade CTA `<a className="inline-flex min-h-11 ...">`) enforce a minimum 44px (`min-h-11`) touch target height.
   - Modals (`ManageWhatsappModal`, `TenantDetailModal`) trap focus and support `Escape` dismissal via the shared `Modal` component.

---

## 8. Low-Severity / Informational Observations

1. **[LOW / Informational] Raw Body Fallback in `BotCenterWebhooksController`**:
   - `resolveRawBody` falls back to `JSON.stringify(parsedBody)` if `request.rawBody` is `undefined` (e.g., in unit tests that bypass NestJS `rawBody: true` middleware). In production (`main.ts`), `rawBody: true` is enabled on the Nest Express adapter so the exact wire bytes are verified.
2. **[LOW / Informational] `instanceId` Path Segment Encoding in `BotCenterClientService.connectInstance`**:
   - `connectInstance` interpolates `instanceId` into `${baseUrl}/v1/instances/${instanceId}/connect`. While `instanceId` originates from BotCenter's own `ensureInstance` response, wrapping it with `encodeURIComponent(instanceId)` is recommended as defense-in-depth.
