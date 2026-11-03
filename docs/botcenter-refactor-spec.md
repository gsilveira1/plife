# BotCenter / WhatsApp refactor — spec & frozen contract

Swarm: `feature-development-swarm` (PM → Architect → Backend ∥ Frontend → QA → Security → GitOps).
Contracts already frozen in `packages/contracts/src/{enums,clients,botcenter}.ts`. **Do not change them without telling the orchestrator.**

## Requirements (acceptance criteria)

1. **Bot toggle** — a tenant whose plan/override includes the WhatsApp add-on (`TenantWhatsappStatus.enabled`) can
   activate/deactivate the conversational state machine (bot).
   - `PUT /v1/whatsapp/bot` `{ enabled }` → `{ botId, instanceId, enabled }` (`tenant:manage`, audited
     `whatsapp.bot.enable` / `whatsapp.bot.disable`). Add-on off → `403 WHATSAPP_FEATURE_DISABLED`; no instance →
     `409 WHATSAPP_INSTANCE_NOT_READY`.
   - `POST /v1/whatsapp/bot/publish` stays as backwards-compatible alias of `enabled: true`.
   - `TenantWhatsappStatus.botPublished` is the activation flag (no new field).
   - **Bot id is per tenant**: `personallife-assistant-<tenantId>` (≤ 63 chars, lowercase). The previous global id made
     each tenant's publish overwrite `instance_ids` of the other tenants (BotCenter: an instance has ≤ 1 bot, `PUT` is
     the full binding list).
   - Enable = `PUT /v1/bots/{botId}` with `instance_ids: [instanceId]`; disable = same bot with `instance_ids: []`
     (BotCenter has no DELETE; empty list unbinds). Persist `botPublished` accordingly.
   - If the add-on is turned off (plan/override) the bot must not act: webhooks/callbacks/eligibility treat the tenant as
     `BOT_DISABLED`.
2. **Portfolio + delinquency guard (single policy)** — every WhatsApp recipient (tenant send *and* bot contact) is
   checked by one `ClientEligibilityPolicy`/service:
   - phone (normalized with `normalizeBrazilPhone`) must match a non-deleted client of the tenant →
     else `NOT_IN_PORTFOLIO`;
   - every matching client must be `status = ACTIVE` → else `CLIENT_INACTIVE`;
   - every matching client must have `paymentStatus = CURRENT` → else `CLIENT_OVERDUE`.
   - Precedence when several apply: `NOT_IN_PORTFOLIO` > `CLIENT_INACTIVE` > `CLIENT_OVERDUE`.
   - Tenant send (`POST /v1/clients/:id/whatsapp/messages`): the path client is always part of the checked set, even
     when `phone` overrides the destination (the override must also be in the portfolio). Blocked →
     `422` DomainError with code `WHATSAPP_RECIPIENT_BLOCKED`, `extensions.reason = <WhatsappBlockReason>`;
     nothing is sent; audit `whatsapp.message.blocked` (reason in `reason`).
   - Bot: new signed endpoint `POST /v1/webhooks/botcenter/eligibility` (same signature scheme as the callbacks,
     `BOTCENTER_BOT_SIGNING_SECRET ?? BOTCENTER_WEBHOOK_SECRET`) → `BotCenterEligibilityResponse`. Tenant resolved
     from `external_ref` (`tenant_<uuid>`/`trainer_<uuid>`); unknown tenant / bot disabled / add-on off / blocked →
     `eligible:false` (fail closed). The bot definition gets a new initial state `verificar_carteira` with
     transitions `[external(url=.../eligibility, expect /eligible == true, timeout 2000ms) → boas_vindas,
     any → bloqueado]`; `bloqueado` is a **silent** final state (do not disclose the delinquency to the contact).
   - Bot callbacks (`workout-request`, `schedule-evaluation`) and `message.received` re-run the policy; blocked or
     bot-disabled → ack `200` with `ignored` set and a `warn` log (no action recorded as processed work).
3. **Via BotCenter option on every send** — every UI place that sends a message to a client must offer
   "Send via BotCenter" when `useWhatsappStatus().enabled`:
   - `LinkPinTab` (already has a form; keep, make it the shared component) and the client link share
     (`wa.me` button stays as the manual option),
   - `RequestLinkModal` (anamnesis link: add "send via BotCenter" next to the `wa.me` option, kind `MAGIC_LINK` with
     `url`),
   - extract a reusable `SendViaBotCenter` component/hook (`features/whatsapp/`) used by both. When the add-on is
     off the option is hidden (not just disabled) and when the recipient is blocked the API error is translated
     (`tError`) with the reason.
4. **Client payment status** — new `Client.paymentStatus` (`CURRENT` default | `OVERDUE`), editable by the tenant
   (`PATCH client` with `paymentStatus`, permission `client:write`, versioned update), shown in client detail/list
   and editable in the client form; i18n pt-BR/en keys in `apps/web/src/i18n`.
   Prisma: `enum ClientPaymentStatus`, column `paymentStatus` default `CURRENT`, additive migration
   (`prisma/migrations/<ts>_client_payment_status`), no RLS change (existing `clients` policy applies).

## Refactor (behaviour-preserving) targets

- `BotCenterWhatsappService.sendClientMessage` (80 lines): extract guard clauses (`assertAddOnEnabled`,
  `assertInstanceReady`), recipient resolution and the eligibility policy; no function > 50 lines.
- The three duplicated "enabled / instance / configured" checks in `connectInstance`, `publishBot`,
  `sendClientMessage` → shared private helpers.
- New files (suggested): `client-eligibility.policy.ts` (pure, unit-tested), `botcenter-bot.ts` (id + definition).

## Quality gates

TDD (red→green) per change; `pnpm --filter @personallife/{contracts,api,web} test|typecheck|lint` green; Zero Silent
Failures (typed DomainErrors with HTTP status, `warn`/`info` logs, audit rows); Conventional Commits
(`refactor(botcenter): …`, `feat(botcenter): …`); never log phone numbers in clear (mask).
