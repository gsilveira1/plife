# Feature Specification: BotCenter Webhook Registration, Event Reception & HMAC-SHA256 Verification

## 1. Overview & Business Value
PersonalLife integrates with **BotCenter** (`http://localhost:13000` in local development) as its multi-tenant WhatsApp communication and conversational state machine hub. To receive real-time WhatsApp message events, delivery receipts, conversational state transitions (including human handoff to the personal trainer), instance connectivity updates, and bot action callbacks (`call_webhook`), PersonalLife (`apps/api`) must:
1. Validate and expose environment configuration for BotCenter API credentials and webhook/bot signing secrets (`BOTCENTER_BASE_URL`, `BOTCENTER_API_KEY`, `BOTCENTER_WEBHOOK_SECRET`, `BOTCENTER_BOT_SIGNING_SECRET`).
2. Register the PersonalLife webhook endpoint (`POST /v1/webhooks` on BotCenter) pointing to `http://localhost:3000/webhooks/botcenter` in development for events `["message.received", "message.status", "conversation.transitioned", "instance.status"]`.
3. Expose `@Public()` webhook endpoints protected by strict **HMAC-SHA256 signature verification** (`verifyBotCenterWebhook`) over `<timestamp>.<rawBody>`, replay protection (300-second window), constant-time comparison (`crypto.timingSafeEqual`), and multi-signature rotation support (`v1=<hex1> v1=<hex2>` or comma-separated).
4. Guarantee idempotent event deduplication by `Webhook-Id` / `event.id` and structured observability with zero silent failures.

---

## 2. User Stories & Acceptance Criteria

### AC-1: Environment Configuration (`apps/api/.env` & `apps/api/src/config/app-config.ts`)
- `EnvSchema` in `apps/api/src/config/app-config.ts` validates:
  - `BOTCENTER_BASE_URL`: optional URL (`z.url({ protocol: /^https?$/ }).optional()`).
  - `BOTCENTER_API_KEY`: optional non-empty string (`z.string().min(1).optional()`).
  - `BOTCENTER_WEBHOOK_SECRET`: optional `whsec_...` secret (`z.string().regex(/^whsec_[A-Za-z0-9_-]{43}$/).optional()`).
  - `BOTCENTER_BOT_SIGNING_SECRET`: optional `whsec_...` secret (`z.string().regex(/^whsec_[A-Za-z0-9_-]{43}$/).optional()`).
- `apps/api/.env` has `BOTCENTER_WEBHOOK_SECRET` populated from `POST /v1/webhooks` on BotCenter.

### AC-2: Raw Body Preservation in HTTP Pipeline (`apps/api/src/bootstrap.ts`)
- Express JSON body parser in `bootstrap.ts` preserves the exact unparsed bytes on `request.rawBody` via `express.json({ ..., verify })` so HMAC-SHA256 verification operates on the exact wire bytes.

### AC-3: `verifyBotCenterWebhook` & Signature Verification
- Validates `Webhook-Signature`, `Webhook-Timestamp`, and `Webhook-Id` headers against `<timestamp>.<rawBody>` using HMAC-SHA256 and `timingSafeEqual`.
- Enforces 300-second anti-replay window (`Math.abs(nowSeconds - timestampSeconds) <= 300`).
- Supports multiple `v1=<hex>` signatures separated by whitespace or commas during 24h secret rotation.
- Rejects invalid/missing/expired signatures with `401 Unauthorized` (`UnauthenticatedError` -> RFC 9457 Problem Details).

### AC-4: `POST /webhooks/botcenter` & Bot Action Callbacks
- `POST /webhooks/botcenter` (and `/v1/webhooks/botcenter`) verifies `BOTCENTER_WEBHOOK_SECRET`, validates `BotCenterWebhookEvent`, deduplicates by `Webhook-Id` / `event.id`, and handles `message.received`, `message.status`, `conversation.transitioned` (detecting `handoff: true`), and `instance.status`.
- `POST /webhooks/botcenter/workout-request` and `POST /webhooks/botcenter/schedule-evaluation` verify `BOTCENTER_BOT_SIGNING_SECRET` (or `BOTCENTER_WEBHOOK_SECRET` fallback), validate `BotCenterBotCallbackRequest`, deduplicate by `Webhook-Id`, and record the student action request.
