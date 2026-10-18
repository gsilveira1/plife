# Adversarial review of the MVP (wave 3)

- Date: 2026-10-17
- Scope: `git diff main..develop` at `53f9921` (all six wave 2 slices, the route wiring, and the e2e fixes).
- Reviewers: architecture, security (OWASP and zero trust), accessibility (WCAG 2.2 AA). All three reviews were read-only.
- Verdict: **CHANGES_REQUESTED**, then **APPROVED** for `v0.1.0` after the fixes of section 3. No cross-tenant IDOR, no route without an access decorator, and no tenant table without RLS were found. The LGPD gaps and the outbox binding must be fixed before the `v0.1.0` tag.

## 1. Findings

IDs: `A` = architecture, `S` = security, `X` = accessibility. Status values: `open`, `fixed`, `deferred`.

### 1.1 HIGH

| ID    | Finding                                                                                                                                                                                                                                                              | Location                                                             | Status |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ------ |
| A1/S1 | The LGPD export has no registered contributors, so it returns empty sections and reports them as complete. The anonymization clears only the `clients` row: anamnesis ciphertext, assessments, posture photos, session notes, consents, and idempotency copies stay. | `apps/api/src/clients/client-export.ts:58`, `clients.service.ts:395` | open   |
| A2    | Outbox entries are not bound to the link session that made them. On a shared device, client B can send or discard the offline sets of client A.                                                                                                                      | `apps/web/src/offline/outbox.ts:103`, `offline/db.ts:8`              | open   |
| A3    | The client page loads about 213 KB of gzipped JavaScript (all Zod contracts, all i18n, auth store). No CI size budget.                                                                                                                                               | `packages/contracts/package.json`, `apps/web/src/i18n/pt-BR.ts`      | open   |
| X1    | The focus ring of the client area has 1.38:1 contrast (3:1 is necessary). The token test does not check `--focus`.                                                                                                                                                   | `apps/web/src/styles/tokens.css:45`                                  | open   |
| X2    | The yes/no anamnesis radios are `sr-only` and their label shows no focus.                                                                                                                                                                                            | `features/anamnesis/client/QuestionField.tsx:14,40`                  | open   |
| X3    | The rest timer is a live region that speaks each second, and it does not announce the end.                                                                                                                                                                           | `features/link/RestTimer.tsx:66`                                     | open   |

### 1.2 MEDIUM

| ID    | Finding                                                                                                                                                                                            | Location                                                                                         | Status |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------ |
| S2    | `GET /v1/anamneses/:id` returns the answers of a deleted client.                                                                                                                                   | `anamnesis.service.ts:158`                                                                       | open   |
| S3/A7 | The idempotency store keeps full response bodies (personal data, a magic link URL if a caller sends the header) with no TTL and no purge. A session of 30 sets keeps about 465 copies of set rows. | `common/idempotency/idempotency.interceptor.ts:72`                                               | open   |
| S4    | No lockout for each account on MFA codes, and an accepted TOTP step can be used again in its window.                                                                                               | `auth/auth.service.ts:199,236`                                                                   | open   |
| A4    | Each Prisma call outside `$transaction` is its own interactive transaction. `GET /link/sheet` does more than 30 round trips.                                                                       | `tenancy/prisma.service.ts:42`                                                                   | open   |
| A5    | The platform configuration is read without a cache, parsed in three places, and parse errors fall back to defaults with no log. `planLimitOf` is copied.                                           | `magic-links.service.ts:483`, `clients/plan-limit.ts:18`, `training-logs/domain/dashboard.ts:37` | open   |
| A6    | No job runner. Anamnesis expiry runs only inside a `GET`, the anonymization script has no schedule and no lock, and nothing purges `idempotency_keys`.                                             | `anamnesis-expiry.service.ts:13`, `clients.service.ts:436`                                       | open   |
| A8    | Missing indexes: `training_sessions.workoutId` (a RESTRICT foreign key), `magic_links.anamnesisId`, `workout_exercises.exerciseId`, `clients (tenantId, name, id)`.                                | `prisma/schema.prisma:596-663`                                                                   | open   |
| A9    | The dashboard reads all clients without a limit and sends their ids as `IN` lists to four queries.                                                                                                 | `training-logs.service.ts:253`                                                                   | open   |
| A10   | Copied logic: `requireClient` in 7 services, the sheet mapper in two modules, 5 cursor codecs.                                                                                                     | see the review text                                                                              | open   |
| A11   | Errors without telemetry: blocked outbox entries, flush failures, failed photo deletes, malformed hashes, failed audit writes.                                                                     | `offline/outbox.ts:123`, `media/media.service.ts:57`, `audit/audit.interceptor.ts:44`            | open   |
| A12   | Admin library writes write the audit row after the commit, and audit errors are swallowed.                                                                                                         | `admin/admin.controller.ts:236`                                                                  | open   |
| X4    | Borders and the off state of the switch have less than 3:1 contrast.                                                                                                                               | `tokens.css:22,65`, `clients/tabs/EntitlementsTab.tsx:58`                                        | open   |
| X5    | Focus gets lost after route changes and view swaps. `document.title` never changes.                                                                                                                | `features/shell/Shell.tsx:61`, `link/SessionScreen.tsx:122`                                      | open   |
| X6    | Each field error is `role="alert"`, so N errors give N+1 announcements, and focus stays on the submit button.                                                                                      | `components/Input.tsx:70`                                                                        | open   |
| X7    | `opacity-80` text on the selected workout has 4.01:1 contrast.                                                                                                                                     | `link/WorkoutTab.tsx:131`                                                                        | open   |
| X8    | Toasts close after 4 s without a pause, and some have two live regions.                                                                                                                            | `stores/uiStore.ts:83`, `components/Toast.tsx:27`                                                | open   |
| X9    | The PIN lockout countdown is a live region that speaks each second.                                                                                                                                | `link/PinScreen.tsx:76`                                                                          | open   |

### 1.3 LOW

| ID      | Finding                                                                                                                                                                                                                    | Location                                                        | Status |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ------ |
| A13     | TOCTOU: `appendSets` checks `finishedAt`, and `archive` checks `ACTIVE`, outside the transaction.                                                                                                                          | `training-logs.service.ts:394`, `workout-sheets.service.ts:236` | open   |
| A14     | Long functions: `unlock` (115 lines), `startSession`.                                                                                                                                                                      | `magic-links.service.ts:197`, `training-logs.service.ts:299`    | open   |
| S5      | `mediaUrl` accepts any URL scheme (`javascript:`).                                                                                                                                                                         | `packages/contracts/src/exercises.ts:44`                        | open   |
| S6      | 500 logs can contain personal data from Prisma validation messages.                                                                                                                                                        | `common/errors/problem-details.filter.ts:217`                   | open   |
| S7      | Orphan uploads are never removed. `POSTURE_PHOTO` accepts `.mp4`. `EXERCISE_MEDIA` has no user.                                                                                                                            | `media/media.service.ts:25`, `media/media-keys.ts:22`           | open   |
| S8      | Account enumeration on register and forgot password. `startFromTrainer` uses the read policy for a write.                                                                                                                  | `auth/auth.service.ts:89,302`, `training-logs.service.ts:187`   | open   |
| X10-X15 | Chart lines with the same color in the client area, no `prefers-reduced-motion`, some targets under the project rule, set buttons hide their values, effort scale without the radio keyboard pattern, fixed `theme-color`. | see the review text                                             | open   |

## 2. Verified controls

- Default deny on all routes. Ownership policies on all client resources. Link scope bound to `principal.clientId`. Entitlements applied in the API.
- RLS with ENABLE and FORCE on all 21 tenant tables. `forPlatform()` only in the admin module, with a test.
- Atomic PIN reservation and lockout. Link JWT checked for revoke, version, and expiry on each request. Refresh rotation with reuse detection.
- Global Zod pipe, `ParseUUIDPipe`, body limits, JSON only. Media key regex and timing-safe HMAC. Actor-scoped idempotency keys.
- AES-256-GCM anamnesis answers with a tenant data key and audited reads.
- Web: access token only in memory, no `dangerouslySetInnerHTML`, telemetry allow-list, strict CSP. `lang="pt-BR"`, skip links, native `<dialog>`, chart data tables, no hard-coded strings, HSL tokens with a contrast test.

## 3. Fixes and follow-ups

Six fix branches, merged into `develop` on 2026-10-17: `bugfix/auth-hardening`, `bugfix/lgpd-privacy`, `feature/jobs-runner`, `feature/db-performance`, `bugfix/a11y-fixes`, `bugfix/outbox-client-bundle`. After the merges, the full gate, 46 BDD scenarios, and 25 e2e tests (`chromium-mobile`, `desktop`) pass. The client page loads 172 KB of gzipped JavaScript (before: 211 KB), and CI checks a budget of 188 KB.

Follow-ups (not in `v0.1.0`):

1. A10: copied logic (`requireClient`, the sheet mapper, cursor codecs).
2. A14: the long functions `unlock` and `startSession`.
3. S7: orphan uploads. A cleanup needs a staging prefix or a table of issued uploads.
4. S8: `POST /v1/auth/register` still returns 409 for a known e-mail. A fix needs a product rule (for example the same 202 and a notice e-mail).
5. The reset e-mail goes out after the answer; a send failure is only logged. Move it to a pg-boss job.
6. The admin anamnesis template save still writes its audit row through `@Audited` (same class as A12).
7. Shared device: `workoutSessionStore` keeps one session for each device. Client B overwrites the local workout state of client A (no leak: the screen shows a session only for its own sheet, and the sets of A stay in the outbox). (fixed in patch 2, v0.3.0)
8. Some field errors still use `role="alert"` (`features/exercises/Select.tsx`, `features/admin/fields.tsx`), and `Select.tsx` uses `border-border`.
9. The nginx CSP blocks the inline theme script of `Base.astro` (`script-src 'self'` without a hash), so the theme can flash on load. (fixed in patch 2, v0.3.0)
10. `webkit-mobile` e2e did not run locally (WebKit is not installed). CI runs it.
