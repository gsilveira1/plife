# Adversarial review of patch 2 (service plans, e-mail, and operations)

- Date: 2026-10-18
- Scope: `git diff v0.2.0..develop` at `e0056cd` (the foundation, the nine wave A slices, the integration wiring, and the wave B refactors).
- Reviewers: architecture, security (OWASP and zero trust), accessibility (WCAG 2.2 AA) and responsible design. All three reviews were read-only. The reviewers checked the code paths, ran the tests, sent requests to a temporary API, and checked the pages in Chromium with Playwright.
- Gate before the review: lint, typecheck, format, unit tests, build, 298 integration tests, and 54 BDD scenarios passed. The client page was 184.3 KB of the 188.0 KB budget.
- Verdict: **CHANGES_REQUESTED**, then **APPROVED** for `v0.3.0` after the fixes of section 2. Rule of the HITL (CLAUDE.md 4.2): fix all HIGH and MEDIUM findings before the tag.
- No cross-tenant IDOR, no route without an access decorator, no SQL injection, and no RLS gap on `service_plans` and `client_service_plans` were found.

## 1. Findings

IDs: `P2-A` = architecture, `P2-S` = security, `P2-W` = accessibility and responsible design. Status values: `fixed`, `accepted`, `deferred`.

### 1.1 Found before the review (wave A reports)

| ID       | Severity | Finding                                                                                                                                                                   | Status |
| -------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| P2-PRE-1 | HIGH     | The nginx CSP blocked the three inline scripts of the build. Thus no React island started in production, and the theme flashed.                                           | fixed  |
| P2-PRE-2 | HIGH     | The sign-up stored the password before the e-mail confirmation. An attacker could register the e-mail of another person with a password of the attacker.                  | fixed  |
| P2-PRE-3 | MEDIUM   | The sheet builder could write a saved sheet back as a draft (the autosave timer ran after the clear of the draft).                                                        | fixed  |
| P2-PRE-4 | MEDIUM   | On a shared device, client B overwrote the local workout state of client A.                                                                                               | fixed  |
| P2-PRE-5 | MEDIUM   | The confirm created the user and the tenant in two transactions: a failure left a user with no tenant.                                                                    | fixed  |
| P2-PRE-6 | MEDIUM   | The preview script set `JWT_ACCESS_SECRET`/`JWT_LINK_SECRET` (the API needs RS256 keys) and a master key of 36 bytes, so a preview API could not start.                   | fixed  |
| P2-PRE-7 | MEDIUM   | Some lists answered 500 for a cursor with an id that is not a UUID, and the admin lists ignored the cursor and sent the first page.                                       | fixed  |
| P2-PRE-8 | LOW      | `ExercisesRepository.update` wrote `active: input.active ?? true`, so an update without `active` made an inactive tenant exercise active again.                           | fixed  |
| P2-PRE-9 | LOW      | `api-client` used `UserPage`, `AdminUser`, and `AdminTenant` where the API answers `AdminUserPage`, `AdminUserDetail`, and `AdminTenantDetail`; the parse dropped fields. | fixed  |

### 1.2 HIGH

| ID    | Finding                                                                                                                             | Status |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------- | ------ |
| P2-W1 | On a phone (320 to 414 px), the bottom bar had 8 items and hid "Planos" and "Conta". The admin bar had the same overflow at 360 px. | fixed  |

### 1.3 MEDIUM

| ID    | Finding                                                                                                                                         | Status |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| P2-A1 | A client plan with a future start became the current plan at once; the plan in force went to the history and the counts moved early.            | fixed  |
| P2-A2 | A preview could not show any confirmation or reset link (`NODE_ENV=production` with the log transport).                                         | fixed  |
| P2-A3 | One failed pg-boss start at boot stopped the job runner (and all the auth e-mails) until a manual restart, and `/health/ready` did not show it. | fixed  |
| P2-S1 | A second sign-up of an open e-mail replaced the name, the tenant name, and the terms version, and the first link stayed valid.                  | fixed  |
| P2-S2 | The links carried the token in the query string, so nginx wrote it to the logs and the browser sent it as the Referer.                          | fixed  |
| P2-S3 | No global or daily limit on the auth e-mails: an attacker could fill Mailpit and push out the real e-mails.                                     | fixed  |
| P2-S4 | The confirm page opened a session when it loaded (login CSRF, and a mail scanner could use the token).                                          | fixed  |
| P2-W2 | Two navigation links had the same name "Planos".                                                                                                | fixed  |
| P2-W3 | After the sign-up submit, the focus went to `BODY`, and the status text was often not read.                                                     | fixed  |
| P2-W4 | The tasks panel removed the open dialog without `close()`, so the focus went to the top of the page.                                            | fixed  |
| P2-W5 | "Ver jobs" had an accessible name that did not contain the visible text (WCAG 2.5.3).                                                           | fixed  |
| P2-W6 | The edit link of a plan card hid the price, the period, the client count, and the status from screen readers.                                   | fixed  |
| P2-W7 | On `/app/account/plans`, two navigation links had `aria-current="page"`.                                                                        | fixed  |

### 1.4 LOW

| ID              | Finding                                                                                                                                                                                                                                                                                                                                                                                                                         | Status   |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| P2-A4           | The overview and the list of the tasks panel scanned `pgboss.job_common`. The list now has a 7-day default range and an index.                                                                                                                                                                                                                                                                                                  | fixed    |
| P2-A5           | A second confirmation e-mail made the first link invalid. The row now keeps the two most recent token hashes.                                                                                                                                                                                                                                                                                                                   | fixed    |
| P2-A6           | A PUT of the same plan with an explicit `startsOn` ignored the date.                                                                                                                                                                                                                                                                                                                                                            | fixed    |
| P2-A7           | A parallel deactivation could commit between the active check and the insert of a client plan (RN46).                                                                                                                                                                                                                                                                                                                           | fixed    |
| P2-A8           | With `MEDIA_ENABLED=false`, a posture row with photos failed the whole answer (503).                                                                                                                                                                                                                                                                                                                                            | fixed    |
| P2-A9           | Copied logic: two config parsers with different defaults, four UUID patterns, two "send the primary job" paths.                                                                                                                                                                                                                                                                                                                 | fixed    |
| P2-S5           | Mailpit did not require the UI password or SMTP auth, and any app of the Fly organization could reach it.                                                                                                                                                                                                                                                                                                                       | fixed    |
| P2-S6           | `acceptedTermsVersion` had no maximum length and was not compared with the current terms version.                                                                                                                                                                                                                                                                                                                               | fixed    |
| P2-S7           | The client plan write check used `ClientPolicy.canRead`.                                                                                                                                                                                                                                                                                                                                                                        | fixed    |
| P2-S8           | IndexedDB keeps up to 10 workout states of other clients (30 days) under the raw link token.                                                                                                                                                                                                                                                                                                                                    | deferred |
| P2-S9           | The tasks panel wrote the raw database error text to the log (RC05). The job runner had the same defect in `logRuntimeError`.                                                                                                                                                                                                                                                                                                   | fixed    |
| P2-S10          | Every trainer of a tenant can write every plan and sees the client count of each plan.                                                                                                                                                                                                                                                                                                                                          | accepted |
| P2-W8 to P2-W21 | Focus after "Encerrar" and "Tentar de novo", target size of the back link, required marks, the search announcement, the select border contrast, the reveal toggle state, the media notice announcement, pt-BR text (plurals, "caracteres", "Tarefas", "Abdômen e lombar"; the plan codes FREE, START, PRO, and STUDIO stay as product names, HITL decision 2026-10-19), the e-mail expiry and colors, the duplicate name error. | fixed    |

## 2. Fixes

Four fix branches, merged into `feature/patch2-fixes` on 2026-10-18, then into `develop`: `bugfix/signup-hardening`, `bugfix/jobs-hardening`, `bugfix/service-plans-fixes`, `bugfix/web-nav-fixes`. Each defect has a regression test that failed before its fix.

Main decisions (details in section 8.3 of `docs/implementation-plan.md`):

- Sign-up (HITL): the register form asks only for the name and the e-mail. The confirm page shows the e-mail of the token (`POST /v1/auth/register/preview`) and asks for the password. One transaction claims the pending row and creates the user, the tenant, the memberships, and the audit row. An open row does not change on a second sign-up, and its expiry does not grow. The links carry the token in the fragment (`#token=`); nginx writes no access log line and sends `Referrer-Policy: no-referrer` and `Cache-Control: no-store` for the two pages. The reset token has an atomic single-use claim.
- E-mail limits: `AUTH_MAIL_IP_DAILY_LIMIT` (20) and `AUTH_MAIL_GLOBAL_HOURLY_LIMIT` (200). Over a limit the route still answers 202, sends nothing, and gives the alert metric `personallife.auth.mail_limited`.
- Job runner (orchestrator change of the P2-A3 fix): `/health/ready` answers 503 only when the database does not answer. A runner that does not run gives `degraded` with 200, because the API app has one Fly machine and a failed check stops all its traffic. The API runner starts again with a backoff and then every 5 minutes until it runs; the limit gives one alert. The media worker exits at the limit, so Fly restarts it.
- Tasks panel: an active task cannot be cancelled (pg-boss changes only the row). A retry that collides with a live task of the same singleton key gives 409 `JOB_STATE_CONFLICT`.
- Service plans (HITL): `startsOn` is today or a past date. The assignment locks the plan row (`FOR SHARE`). One price parser serves the admin config and the plan forms.
- Navigation (HITL): the trainer bar has 6 items. "Planos da plataforma" and "Modelos de anamnese" are links on the "Conta" page. The admin phone bar has 4 sections and "Mais". A test fails when a bar has more than 6 items.

## 3. Accepted risks and follow-ups (not in `v0.3.0`)

1. P2-S8: key the workout entries of a shared device with a hash of the link token, and remove the entry of the owner when the link session ends or locks.
2. P2-S10: decide the rights of a trainer on the plans when the STUDIO interface exists (HITL decision: keep for now).
3. The auth e-mail limit counters and the throttler are in the memory of each API machine. Move them to PostgreSQL before production runs more than one API machine.
4. A worker can take a `created` task between the read and the cancel of the panel; then one e-mail can go out after the cancel.
5. The jobs panel writes the audit row after the pg-boss action; a failed commit leaves no audit row.
6. The redaction pattern of the tasks panel does not match `name`, `phone`, or `cpf` (the payloads hold ids only).
7. `ClientPolicy.canWrite` accepts `client:write` without a read permission for an owned client. All the current roles also have a read permission.
8. The exercise search reads ids with raw SQL and then `{ id: { in: ids } }`. Add a `pg_trgm` index when one tenant has thousands of rows.
9. Old `?token=` reset links still work in `v0.3.0`. Remove this support in `v0.4.0`.
10. The preview apps run in the Fly organization of production. Move them to a separate organization (HITL decision; see the `WARNING:` in `infra/fly/README.md`).
11. Functions over 50 lines that patch 2 changed only a little (for example `SheetBuilder`, `LibraryPage`, `ExerciseFormInner`) and `createWorkoutSessionStore` (client page size budget). The list is in the report of `refactor/long-functions`.
12. Contract phase of section 15.8: remove `Exercise.mediaUrl`.

## 4. Steps before the deploy of `v0.3.0`

CAUTION: without these secrets, the API release and Mailpit do not start.

1. Set the Fly secret `MAIL_SMTP_URL` (with the SMTP credentials) on `personallife-api` and `personallife-api-staging`.
2. Set `MP_UI_AUTH` and `MP_SMTP_AUTH` on both Mailpit apps (each password at least 16 characters).
3. Deploy to staging. Open the login page and check that the browser console shows no CSP error (the CSP defect P2-PRE-1). Check that the API log shows the real client addresses (`Fly-Client-IP`).
