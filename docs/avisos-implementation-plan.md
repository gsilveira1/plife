# Notices (Avisos) and Operation Alerts: Implementation Plan

Status: draft for review, 2026-12-05.
Language: ASD-STE100 Simplified Technical English, as `docs/implementation-plan.md` (line 4) requires. UI text and e-mails stay in pt-BR.

## 1. Sources

This plan uses only the resolution comments of the closed tickets of map [#17](https://github.com/gsilveira1/plife/issues/17).

| Ticket                                               | Decision area                                           |
| ---------------------------------------------------- | ------------------------------------------------------- |
| [#18](https://github.com/gsilveira1/plife/issues/18) | Meta quality, limit, and template signals (research)    |
| [#19](https://github.com/gsilveira1/plife/issues/19) | Evolution connection signals (research)                 |
| [#20](https://github.com/gsilveira1/plife/issues/20) | Notice model, read state, grouping, retention, delivery |
| [#21](https://github.com/gsilveira1/plife/issues/21) | Trigger and resolution of each notice type (8 types)    |
| [#22](https://github.com/gsilveira1/plife/issues/22) | E-mail for urgent notices                               |
| [#23](https://github.com/gsilveira1/plife/issues/23) | Bell UI, variant A                                      |
| [#24](https://github.com/gsilveira1/plife/issues/24) | Operation alerts of WhatsApp (Grafana + Discord)        |

Terms:

- **Notice** (pt-BR "Aviso"): an in-app item for one user of a tenant. Code name: `notices`.
- **Alert** (pt-BR "Alerta"): an operation signal for the platform team. It goes only to Grafana Cloud and Discord.

## 2. Rules for all steps

1. Each step is one branch `feature/notices-<step>` and one pull request.
2. Do not start a step before its preconditions are merged.
3. A step is complete only when its gate passes: `pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm test:int && pnpm test:bdd`, plus the e2e tests of the step in CI.
4. Change `@personallife/contracts` only with additive edits (section 2 of `docs/implementation-plan.md`).
5. Use additive migrations, named `<timestamp>_notices_<change>`.
6. Do not write a client name, phone, e-mail, or token in a notice row, a log, or a metric (RC05).

## 3. Dependency on the WhatsApp map

The WhatsApp module (map [#1](https://github.com/gsilveira1/plife/issues/1)) is not in `main`. Thus, this plan has two parts:

- **Part A (steps 1 to 6)**: no WhatsApp dependency. You can start now.
- **Part B (steps 7 to 10)**: each step names the WhatsApp capability that must exist first.

```
1 model ─► 2 service+API ─► 3 retention
                 │
                 ├─► 4 anamnesis notices ─► 5 bell UI
                 │
                 └─► 6 urgent e-mail
Part B (after the WhatsApp slices):
2 ─► 7 message notices    2+6 ─► 8 own number down    2+6 ─► 9 quota
WhatsApp metrics ─► 10 operation alerts
```

## 4. Notice catalogue (from #21)

| Type (enum)             | Created when                                                                                                   | Group key       | Resolved when                                                | Urgent           | E-mail           |
| ----------------------- | -------------------------------------------------------------------------------------------------------------- | --------------- | ------------------------------------------------------------ | ---------------- | ---------------- |
| `ANAMNESIS_SUBMITTED`   | Anamnesis goes to SUBMITTED with no "yes" in PAR-Q+                                                            | anamnesis       | Trainer opens the anamnesis                                  | no               | no               |
| `MEDICAL_CLEARANCE`     | Anamnesis goes to SUBMITTED with a "yes" in PAR-Q+ (RN38). It replaces `ANAMNESIS_SUBMITTED`                   | anamnesis       | Trainer opens the anamnesis                                  | yes              | no               |
| `ANAMNESIS_EXPIRED`     | The expiry job sets EXPIRED                                                                                    | anamnesis       | A new anamnesis request goes to the same client              | no               | no               |
| `MESSAGE_FAILED`        | A message has a final failure (after 3 attempts). Expected blocks (SAIR, no authorization, quota) do not count | tenant          | The 7-day "with problem" counter is zero                     | no               | no               |
| `CLIENT_REPLIED`        | Each inbound message of the client, on both numbers. SAIR and VOLTAR do not count                              | client          | Trainer opens the WhatsApp panel of the client               | no               | no               |
| `CLIENT_OPTED_OUT`      | SAIR (or a synonym)                                                                                            | client          | VOLTAR from the client                                       | no               | no               |
| `OWN_NUMBER_DOWN`       | `close` 401/402/403/406 not requested by the platform, or 10 min out of `open`                                 | sender (number) | The number is `open` again                                   | yes              | yes              |
| `QUOTA_80`, `QUOTA_100` | Monthly use crosses the band (one time for each band and month)                                                | band + month    | Month changes, or a plan upgrade puts the use below the band | `QUOTA_100` only | `QUOTA_100` only |

Recipient of all types: the tenant owner. Keep the recipient rule in one function, because a future "responsible trainer" changes only that rule.

## Part A

### Step 1. Notice model, RLS, and contracts

Preconditions: none.

Changes:

1. Add the Prisma model `Notice` (table `notices`): `id`, `tenantId`, `userId`, `type`, `subjectKey` (text), `clientId` (nullable), `anamnesisId` (nullable), `senderId` (nullable), `occurrences` (int, default 1), `readAt`, `resolvedAt`, `createdAt`, `updatedAt`. Do not add a text or name column.
2. Add the RLS policy `"tenantId" = app_tenant_id()` and the strict-table test entry.
3. Add a partial unique index on (`tenantId`, `userId`, `type`, `subjectKey`) `WHERE "resolvedAt" IS NULL`. This index makes "one open notice for each type and object".
4. Add an index on (`userId`, `readAt`, `resolvedAt`) for the unread count.
5. Add to contracts: `NoticeType` (the 9 enum values of section 4), `NoticeDto`, `NoticeListQuery`, `NoticeCountDto`, `URGENT_NOTICE_TYPES`.

Validation:

- Integration: `test/int/rls-isolation.int.spec.ts` proves that tenant B cannot read or write the notices of tenant A.
- Integration: a second open row with the same key fails; a new row after `resolvedAt` is set succeeds.

### Step 2. Notice service and API

Preconditions: step 1.

Changes:

1. Add the module `apps/api/src/notices` with `NoticesService`:
   - `raise(tx, tenantId, type, subject)`: find the recipients (tenant owner). For each recipient, upsert the open row. If the row exists, increment `occurrences`, set `readAt = null`, and set `updatedAt = now`. If no open row exists, create one. Return `created: boolean` for step 6.
   - `resolve(tx, tenantId, type, subjectKey)`: set `resolvedAt` on the open rows.
   - `markRead(user, id)`, `markAllRead(user)`.
2. `raise` and `resolve` run in the transaction of the caller. Thus, the notice and the domain change commit together.
3. Add the routes (each with an authenticated-user guard, no new RBAC permission, filter on `userId` of the principal):
   - `GET /v1/notices/count`: unread and not resolved.
   - `GET /v1/notices?tab=unread|all&cursor=`: sort on `updatedAt` descending. "unread" excludes resolved rows.
   - `POST /v1/notices/:id/read`, `POST /v1/notices/read-all`.
4. The list resolves display data at read time: client display name, or `null` when the client is anonymized or deleted. The web shows "Aluno removido" for `null`.
5. Add the module to `app.module.ts` and the endpoints to `@personallife/api-client`. Run the OpenAPI diff.

Validation:

- Unit: grouping rules (new occurrence on open row, new row after resolve, read reset).
- Integration `test/int/notices.int.spec.ts`: user A never sees notices of user B in the same tenant; count excludes read and resolved rows; read-all changes only the rows of the caller.
- BDD: `tests/behavior/features/avisos/avisos.feature` (pt) for count, list tabs, mark read, mark all. Use a test-only seed step that calls the service directly.

### Step 3. Retention and LGPD

Preconditions: step 2.

Changes:

1. Add the scheduled job `notices.purge` (daily) in `jobs/job-definitions.ts`. It deletes rows with `updatedAt` older than 90 days.
2. Add the purger section `notices` to the client anonymization (`apps/api/src/clients/client-purge.ts`). It deletes the rows with that `clientId`. Note: `ClientPurgeSection` derives from `ClientExportSection`. Add `notices` to the export sections too (empty export, because a notice has no personal data), or widen the type. Record the choice in section 6 of `docs/implementation-plan.md`.
3. Delete the notices of a user when the membership of that user is removed (`admin/platform-users.service.ts` line with `membership.delete`, and any later tenant member removal).

Validation:

- Integration: a 91-day-old row is deleted, an 89-day-old row stays.
- Integration: extend `test/int/client-lgpd.int.spec.ts`. After anonymization, no notice of that client exists. The anonymization refuses to run without the `notices` purger.
- Integration: membership removal deletes the notices of that user only.

### Step 4. Anamnesis notices

Preconditions: step 2.

Changes:

1. In `AnamnesisService.submit`, in the same transaction: raise `MEDICAL_CLEARANCE` when the RN38 alert is true; else raise `ANAMNESIS_SUBMITTED`. Subject key: `anamnesis:<id>`.
2. In `AnamnesisService.detail` (trainer read): resolve both types for that anamnesis.
3. In `AnamnesisExpiryService.expirePending`: raise `ANAMNESIS_EXPIRED` for each expired row.
4. In `AnamnesisService.request`: resolve the `ANAMNESIS_EXPIRED` notices of the earlier anamneses of the same client.

Validation:

- Integration: extend `test/int/anamnesis.int.spec.ts` for the four rules. Prove that a submit with "yes" makes only `MEDICAL_CLEARANCE`.
- BDD: extend `features/anamnese/alerta-medico.feature` and `solicitacao.feature` with "o treinador tem 1 aviso não lido do tipo ...".

### Step 5. Bell UI (variant A)

Preconditions: step 4 (it gives real notices for the e2e test).

Changes:

1. Add `apps/web/src/features/notices`: `NoticeBell` in the header of `features/shell/Shell.tsx`, left of the logout button.
2. Count query: TanStack Query, `refetchInterval: 60_000`, `refetchOnWindowFocus: true`. Show "9+" above 9.
3. Open the bell: load the list. Desktop: panel below the bell. Mobile: full screen with "Fechar".
4. Tabs "Não lidos (N)" (default) and "Todos". "Marcar todos como lidos" at the top (desktop) or bottom (mobile).
5. Row: type icon, text, relative time, unread dot. Badge "urgente" for `URGENT_NOTICE_TYPES`. Resolved rows: strikethrough and dimmed, only in "Todos".
6. Click on a row: mark read, then go to the target (anamnesis, Mensagens filtered, sender, plans, WhatsApp panel of the client, anamnesis request).
7. Empty state: "Nenhum aviso novo. Tudo em dia."
8. All strings in `apps/web/src/i18n/pt-BR.ts`. Use the texts of the prototype on branch `claude/project-thread-dnoe3t` (`apps/web/src/features/avisos-prototype`). Do not merge the prototype.
9. No banner and no menu item for urgent notices.

Validation:

- Unit (Vitest + Testing Library): count format, tabs, resolved style, empty state, keyboard focus in the panel.
- E2E `tests/e2e/tests/notices.spec.ts`: the client submits an anamnesis with a "yes" through the link; the trainer sees count 1 and the "urgente" badge; a click opens the anamnesis; the count is 0; the row is resolved in "Todos". Run on the desktop and mobile projects.

### Step 6. Urgent notice e-mail

Preconditions: step 2. (Step 8 and step 9 connect the real types.)

Changes:

1. Add `User.urgentNoticeEmail` (boolean, default true) and a switch "Avisos urgentes por e-mail" on the account page (`/account`).
2. Add the pg-boss queue `notices.mail`, separate from `auth.mail`, with its own limits. Reuse `MailPort` and the template renderer of `auth/mail-templates.ts`.
3. When `raise` creates a new row of type `OWN_NUMBER_DOWN` or `QUOTA_100`, enqueue a job with a start delay of 5 minutes. Do not enqueue on a new occurrence of an open row.
4. The job sends nothing when the notice is read or resolved, when the switch is off, or when a notice e-mail of the same user and type was sent in the last 24 hours. Add a table `notice_mail_log` (`userId`, `type`, `sentAt`) for this check.
5. Content: same sender as the auth e-mails, short subject, tenant name, button that opens the app, link to the account page. No client data. Show only the last 4 digits of a number.
6. No quiet hours.

Validation:

- Integration with `LoggingMailAdapter` and a fake clock: send after 5 minutes; no send when read; no send when resolved; no send when switch is off; second notice in 24 h makes no e-mail; a new row after resolve sends again (after 24 h).
- Integration: the rendered e-mail has no client name, e-mail, or full phone.
- E2E: the trainer turns the switch off and on; the value stays after reload.

## Part B (after the WhatsApp slices)

### Step 7. Message notices

Preconditions: step 2; WhatsApp `Mensagem` table with final failure status and the 7-day "with problem" counter (#10); inbound message routing and SAIR/VOLTAR (#6, #8, #16); client WhatsApp panel (#11).

Changes:

1. On final failure of a message (not an expected block): raise `MESSAGE_FAILED`, subject key `tenant`.
2. When the 7-day counter is zero (in the daily job that computes it, and after a resend succeeds): resolve `MESSAGE_FAILED`.
3. On each inbound message that is not SAIR or VOLTAR: raise `CLIENT_REPLIED`, subject key `client:<id>`. When the trainer opens the WhatsApp panel of the client (the same call that sets unread to zero): resolve it.
4. On SAIR: raise `CLIENT_OPTED_OUT`. On VOLTAR: resolve it.

Validation:

- Integration: each rule, with a fake `WhatsappChannel`. A SAIR makes no `CLIENT_REPLIED`. Three failures make one notice with `occurrences = 3`.
- E2E: a simulated inbound webhook makes a bell row; the click opens the WhatsApp panel; the row is resolved.

### Step 8. Own number down

Preconditions: steps 2 and 6; tenant sender (`WhatsappSender` of type TENANT) and Evolution `CONNECTION_UPDATE` webhook (#9).

Changes:

1. On `close` with `statusReason` 401, 402, 403, or 406, not requested by the platform: raise `OWN_NUMBER_DOWN` at once. Subject key `sender:<id>`.
2. On a state that is not `open`: store `downSince`. A job runs every minute and raises the notice when `downSince` is older than 10 minutes.
3. Add a reconciliation job with `GET /instance/connectionState` for each instance (webhooks can be lost).
4. On `open`: clear `downSince` and resolve the notice.
5. Keep Evolution 2.3.7 pinned (408 changes in 2.4.0-rc2, see #19).

Validation:

- Integration with recorded webhook payloads: 401 raises at once; a platform logout raises nothing; `connecting` then `open` in 2 minutes raises nothing; 11 minutes out of `open` raises one notice; `open` resolves it.
- Integration: the e-mail of step 6 is queued for this type.

### Step 9. Quota notices

Preconditions: steps 2 and 6; monthly quota counter per tenant (quota counts on provider accept, refund on later failure, #10) and plan quotas (#5).

Changes:

1. When an accepted message makes the monthly use cross 80% or 100%: raise `QUOTA_80` or `QUOTA_100`. Subject key `band:<80|100>:<yyyy-mm>`, in the tenant time zone.
2. Do not raise again in the same month for a band. A refund that goes below the band does not resolve.
3. On month change (scheduled job) and on a plan upgrade that puts the use below the band: resolve.

Validation:

- Integration: crossing makes one notice; more sends make no new row; the month job resolves; an upgrade resolves only the bands that are now above the use.
- Integration: `QUOTA_100` queues the e-mail; `QUOTA_80` does not.

### Step 10. Operation alerts of WhatsApp

Preconditions: WhatsApp sender with Meta Cloud API (#9, #12) and Evolution instances. No dependency on the notice module.

Changes:

1. Job `whatsapp.platform-quality` every 15 minutes. It reads `quality_rating` and `health_status` of the platform number. It stores the last state and emits a metric and a log line only on a state change.
2. Webhook handler for `message_template_status_update`. It stores the state and emits a metric with the event (`REJECTED`, `FIRST_PAUSE`, `SECOND_PAUSE`, `DISABLED`). On `DISABLED`, take the template out of the send path.
3. Counters for send attempts and final failures, with the error code label limited to 131048, 132015, 132016, 368, and `other`.
4. A gauge of Evolution instances: total and disconnected for good.
5. Add the Grafana rules to `infra/fly/README.md` section 6, with a runbook column. Critical alerts mention the team in Discord; warnings do not.

| Alert                                            | Warning                                   | Critical                                                              |
| ------------------------------------------------ | ----------------------------------------- | --------------------------------------------------------------------- |
| Platform number quality                          | quality goes to yellow                    | quality goes to red, or `health_status` is LIMITED or BLOCKED         |
| Template status                                  | rejection, first pause                    | second pause, disabled                                                |
| Send failure rate (15 min, at least 50 attempts) | above 5%, or any 131048/132015/132016/368 | above 20%                                                             |
| Evolution instances down (aggregate only)        | above 10%                                 | above 25%                                                             |
| Send queue stopped                               |                                           | the existing rule (job stopped for more than 15 min) becomes critical |

Validation:

- Integration: a fake Graph API response sequence (green, green, yellow) emits one transition. Each template payload of #18 maps to the correct metric label.
- Integration: the failure counters do not include expected blocks.
- No e2e. A manual check in Grafana Cloud with a test contact point is part of the pull request description.

## 5. Not in this plan

These items are parked on map #17. Do not implement them:

- Notice recipient for a "responsible trainer" of a client.
- The relation between the `MESSAGE_FAILED` notice and the "with problem" counter of the WhatsApp map.
- Mute of notice types in the app.
- Alerts panel in the admin console.
- Notices for clients (PWA push).
