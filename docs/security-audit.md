# Security Audit: BotCenter Webhooks & HMAC-SHA256 Verification (`docs/security-audit.md`)

## 1. Executive Summary
- **Target**: `@personallife/contracts` (`src/botcenter.ts`) & `@personallife/api` (`src/botcenter/*`, `src/bootstrap.ts`, `src/config/app-config.ts`)
- **Verdict**: **PASS (0 Critical / 0 High / 0 Medium findings)**

## 2. OWASP Top 10 & Zero Trust Verification

| Control Area | Requirement | Implementation Verified | Status |
| :--- | :--- | :--- | :--- |
| **A02:2021 Cryptographic Failures** | Constant-time HMAC-SHA256 verification over raw bytes | `verifyBotCenterWebhookDetailed` in `apps/api/src/botcenter/botcenter-signature.ts` computes `HMAC-SHA256(secret, "${timestampSeconds}.${rawBody}")` over the raw `Buffer` captured by `express.json({ verify })` in `bootstrap.ts` and compares digests with `crypto.timingSafeEqual`. | PASS |
| **A07:2021 Identification & Auth Failures** | Anti-replay protection & zero-downtime secret rotation | Enforces `Math.abs(nowSeconds - timestampSeconds) <= 300` (5-minute window) and supports multiple space- or comma-separated `v1=<hex>` signatures during the 24-hour rotation window. Missing/invalid signatures throw `UnauthenticatedError` (`401 UNAUTHENTICATED`). | PASS |
| **A03:2021 Injection & Schema Validation** | Strict Zod validation on all webhook payloads & env vars | `BotCenterWebhookEvent` and `BotCenterBotCallbackRequest` validate UUIDs, E.164 phone numbers, enums, and state names before reaching business logic. `BotCenterWebhookSecret` enforces `^whsec_[A-Za-z0-9_-]{43}$`. | PASS |
| **A04:2021 Insecure Design (Idempotency & DoS)** | Bounded deduplication store & body size limit | `BotCenterWebhooksService` deduplicates by `Webhook-Id` / `event.id` with a 24h TTL and hard cap of `MAX_DEDUPE_ENTRIES = 10,000` (FIFO eviction). `bootstrap.ts` enforces a `100kb` JSON body limit. | PASS |
| **A09:2021 Security Logging & Monitoring** | Zero Silent Failures & RFC 9457 Problem Details | Every failed signature verification logs a structured warning (`path`, `webhookId`, `reason`), and `failed` messages, `disconnected`/`banned` instances, and human `handoff` transitions emit structured alert tags. | PASS |
