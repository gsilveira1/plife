# Adversarial review of the notices, part A (steps 1 to 6)

- Date: 2026-12-06
- Scope: `git diff a080461..main` at `fed8bb8` (steps 1 to 6 of `docs/avisos-implementation-plan.md`: model, service and API, retention, anamnesis notices, bell UI, urgent e-mail). Lockfiles and generated files are not in the scope.
- Reviewers: architecture and reliability of jobs, security (OWASP and zero trust) and LGPD, accessibility (WCAG 2.2 AA) and web. The review was read-only. The reviewers read the code paths and the tests. They did not run the gate, because a different process ran the gate in the same checkout.
- References: `docs/avisos-implementation-plan.md`, `docs/implementation-plan.md`, CLAUDE.md sections 1 and 4.2.
- Verdict: **CHANGES_REQUESTED** (before the fixes; see section 3 for the status after the fixes). No HIGH finding. Four MEDIUM findings. Rule of the project (CLAUDE.md 4.2): fix all HIGH and MEDIUM findings before the release tag.
- No cross-tenant read, no IDOR on `POST /v1/notices/:id/read`, no route without an access decorator, no SQL injection, and no RLS gap on `notices` and `notice_mail_log` were found. All the raw statements also filter on `tenantId`. The job payloads, the logs, the metrics, and the e-mails hold no client name, phone, e-mail, or token (RC05).

## 1. Findings

IDs: `AV-A` = architecture and reliability, `AV-S` = security and LGPD, `AV-W` = accessibility and web, `AV-T` = tests. Status values: `open`, `fixed`, `accepted`, `deferred`.

### 1.1 HIGH

None.

### 1.2 MEDIUM

| ID    | Finding                                                                                                                                                                                 | Status |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| AV-A1 | The expiry raises `ANAMNESIS_EXPIRED` for a soft-deleted client. A notice of a soft-deleted client can never become resolved, and its row opens a page that answers 404.                | fixed  |
| AV-A2 | `raise` queues the `notices.mail` job on the pg-boss connection while the transaction of the caller is open. A slow queue can make the domain transaction time out and roll back.       | fixed  |
| AV-W1 | On a phone, the notice panel covers the full screen, but it is not modal: Tab moves the focus to the hidden header and page behind it.                                                  | fixed  |
| AV-T1 | The e2e notice lock is not safe: a holder can lose the lock after 3 minutes, and notice producers outside the lock (the anamnesis expiry) change the exact count of the shared trainer. | fixed  |

### 1.3 LOW

| ID    | Finding                                                                                                                                                                                             | Status       |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| AV-A3 | A send that fails after the SMTP server accepted the message (time-out after `DATA`) deletes the claim, and the retry sends a second e-mail. The class comment says that the job prefers no e-mail. | open         |
| AV-A4 | N+1 in the expiry loop: each expired row runs one recipient query and one upsert.                                                                                                                   | open         |
| AV-A5 | `resolveExpiredNotices` reads all the EXPIRED anamneses of the client first. A parallel expiry can commit a new `ANAMNESIS_EXPIRED` notice that the new request does not resolve.                   | open         |
| AV-A6 | No index serves the list order (`userId`, `updatedAt DESC`, `id DESC`) or the 90-day purge (`tenantId`, `updatedAt`).                                                                               | open         |
| AV-A7 | Module boundary: `NoticesModule` imports all of `AuthModule` (controllers, auth jobs) only for `MAIL_PORT`.                                                                                         | open         |
| AV-A8 | Small debt: `Raised` copies `RaisedNotice`; `@Optional()` on `NoticeMailSender` hides a wiring error; `lastFourDigits` has no caller; two comments are not true.                                    | partly fixed |
| AV-W2 | When the trainer opens an anamnesis from the client page (not from the bell), the API resolves the notice, but the bell count stays old for up to 60 seconds.                                       | open         |
| AV-W3 | The switch "Avisos urgentes por e-mail" sends the name of the cached profile. A name change in a different session is overwritten.                                                                  | open         |
| AV-W4 | `Tabs` sets `aria-controls` to the id of a panel that is not rendered (the inactive tab).                                                                                                           | open         |
| AV-T2 | No web test for the failure of "mark read" (warning toast, then navigation) and of "Marcar todos como lidos" (error toast).                                                                         | fixed        |

## 2. Details of the MEDIUM findings

### AV-A1: notices of a soft-deleted client

Location:

- `apps/api/src/anamnesis/anamnesis-expiry.service.ts:36` and `:51`: the `where` of `updateManyAndReturn` has no filter on `client.deletedAt`.
- `apps/api/src/clients/clients.service.ts:387` (`softDelete`): it revokes the links, but it does not expire the PENDING anamneses and does not resolve the notices of the client.
- `apps/web/src/features/notices/targets.ts:30` to `:35`: the target uses only the ids. A soft-deleted client keeps its ids, so the "client list" fallback does not apply.

Failure scenario:

1. The trainer requests an anamnesis for client C.
2. The trainer deletes client C (soft delete). The link is revoked. The anamnesis stays PENDING.
3. Seven days later, `anamnesis.expire` sets EXPIRED and raises `ANAMNESIS_EXPIRED`. The bell shows "A anamnese de Aluno removido expirou sem resposta".
4. The trainer clicks the row. The PWA opens `/clients/<C>/anamneses`. The API answers 404, because `findClientOrThrow` refuses a deleted client.
5. The notice can never become resolved: `request` and `detail` answer 404 for a deleted client. It stays in "Todos" for 90 days.

The same problem applies to a `MEDICAL_CLEARANCE` notice of a client that the trainer deletes before the trainer opens the anamnesis: the urgent badge stays, and the target is a 404 page.

Fix proposal:

1. In `softDelete`, in the same transaction, expire the PENDING anamneses of the client (no notice) and resolve all the open notices of the client with one UPDATE on `clientId`. Add `NoticesService.resolveForClient(tx, tenantId, clientId)`.
2. In `expirePending`, raise the notice only for a row whose client has `deletedAt` null (or add `client: { deletedAt: null }` to the `where`).
3. In `noticeTarget`, use the client list when `clientName` is null.
4. Add a regression test for each rule (integration and `targets.test.ts`).

### AV-A2: the e-mail job is queued inside the transaction of the caller

Location:

- `apps/api/src/notices/notices.service.ts:84`: `await this.mail?.afterRaise(...)` runs inside `raise`, thus inside the interactive transaction of the caller.
- `apps/api/src/notices/notice-mail.queue.ts:154` to `:180`: `afterRaise` awaits `boss.send` on the pg-boss pool (3 connections, `apps/api/src/jobs/boss.ts:25`).

Failure scenario:

1. Part B step 8 raises `OWN_NUMBER_DOWN` in the transaction of the webhook handler.
2. The pg-boss pool is busy (the workers poll on the same 3 connections), or the database is slow. `boss.send` waits for 6 seconds.
3. The Prisma interactive transaction has the default 5-second time-out. Prisma rolls back the domain change (the state of the sender) with `P2028`.
4. The comment in `notice-mail.queue.ts` says that "a failed enqueue does not stop the domain change". This is true for an error, but not for a slow enqueue.

While the call waits, the transaction also keeps the row lock on the `notices_open_key` entry, so the parallel raises of the same subject wait too.

In part A, no producer raises an e-mail type (`OWN_NUMBER_DOWN` and `QUOTA_100` come in part B). Thus the defect is latent now, but steps 8 and 9 depend on this contract.

Fix proposal (one of these):

1. Transactional enqueue: send the job with the connection of the transaction (pg-boss `send` with the `db` option and an executor that uses `tx.$executeRawUnsafe`). Then a rollback also removes the job, and no network call to a different pool occurs.
2. Or enqueue after the commit: `raise` returns the new rows, and the caller calls `NoticeMailSender.afterRaise` after `$transaction` returns.

Add an integration test with a queue that waits longer than the transaction time-out, and check that the domain change commits.

### AV-W1: the phone panel is not modal

Location: `apps/web/src/features/notices/NoticePanel.tsx:178` to `:183` (`role="dialog"`, `fixed inset-0` below `md`, no `aria-modal`, no focus containment). `apps/web/src/features/notices/NoticeBell.tsx:32` to `:48` handles only Escape and a pointer outside.

Failure scenario:

1. On a phone (360 px), the trainer opens the bell. The panel covers the screen.
2. The trainer presses Tab after "Marcar todos como lidos". The focus goes to the logout button and to the page behind the panel. The focused item is not visible (WCAG 2.4.11 Focus Not Obscured, 2.4.3 Focus Order).
3. A screen reader can read the page behind the panel, because the panel is not marked modal.

Fix proposal: below the `md` breakpoint, make the panel a modal dialog. Use the native `<dialog>` with `showModal()` (the tasks panel of patch 2 uses it, see P2-W4), or set `aria-modal="true"`, contain the focus, and make the rest of the page `inert`. Keep the non-modal popover on desktop. Add a test: on a phone viewport, Tab from the last item goes to the first item of the panel.

### AV-T1: the e2e notice lock

Location:

- `tests/e2e/tests/support/notice-lock.ts:13`: `STALE_MS` is 3 minutes. The directory `mtime` does not change while the lock is held.
- `tests/e2e/tests/notices.spec.ts:64` (time-out 240 seconds), `:74` to `:87` (read-all, then an exact count of 1).

Failure scenarios:

1. Stolen lock: on a slow CI run, the holder keeps the lock for more than 3 minutes (the test time-out is 4 minutes). A second worker deletes the lock as "stale" and submits its anamnesis. The count of the first test becomes 2, and the test fails.
2. Producer outside the lock: the e2e tenant is persistent. The specs leave PENDING anamneses. After 7 days, the hourly `anamnesis.expire` job and the lazy expiry of any anamnesis list (`AnamnesisService.list`) raise `ANAMNESIS_EXPIRED` for the shared trainer. If this occurs between the read-all and the count check, the bell shows "Avisos, 2 não lidos", and the test fails.
3. The lock works only when all the workers run on one machine (`os.tmpdir()`). A sharded CI run removes the protection.

Fix proposal: give the notice test its own tenant. Register a new trainer with the API and Mailpit in the test, or add a seeded trainer only for the notice specs. Then remove `notice-lock.ts`. If a shared trainer must stay, compare the count with the count before the submit (plus 1), and find the row by the client name.

## 3. Fix status (2026-12-06)

Branch `feature/notices-review-fixes`. Each fix has a regression test. We saw each test fail before the fix.

| ID    | Status       | Commit               | Fix                                                                                                                                                                                                                                                                                                                                                                 |
| ----- | ------------ | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AV-A1 | fixed        | `8ba759f`            | `softDelete` expires the PENDING anamneses of the client and calls `NoticesService.resolveForClient` (one UPDATE on `clientId`, all types) in its transaction. `expirePending` expires a row of a deleted client but raises no notice. `noticeTarget` opens the client list when `clientName` is null.                                                              |
| AV-A2 | fixed        | `03609e3`            | Proposal 2 (enqueue after the commit). `raise` makes no call to pg-boss. It returns the rows with `tenantId` and `type`. The caller calls `NoticesService.afterCommit(raised)` after its transaction commits. A rollback sends no job. The job still sends nothing for a notice that does not exist.                                                                |
| AV-W1 | fixed        | `fb61825`            | Below `md` the panel has `aria-modal="true"`, and Tab and Shift+Tab stay in the panel. "Fechar" and the bottom "Marcar todos como lidos" are rendered only on phones. Escape and "Fechar" give the focus back to the bell. The desktop popover does not change.                                                                                                     |
| AV-T1 | fixed        | `b7153b1`            | The lock is removed. The notice test finds the row by the unique client name and the notice by the client of the test (API). It does not check an exact count and does not call `read-all`.                                                                                                                                                                         |
| AV-T2 | fixed        | `3e2eff8`            | Two tests in `NoticeBell.test.tsx`: a failed "mark read" (warning toast, the target page opens) and a failed "Marcar todos como lidos" (error toast, the list stays).                                                                                                                                                                                               |
| AV-A8 | partly fixed | `03609e3`, `d76d21e` | `Raised` is removed (`RaisedNotice` is used). `@Optional()` is removed. The comment of `URGENT_NOTICE_TYPES` is correct. Open: `lastFourDigits` (step 8 uses it or removes it) and the comment in `prisma/migrations/20261206030000_notices_mail/migration.sql` (a change to an applied migration changes its checksum; correct it in a new migration or leave it). |

Notes:

1. AV-A1: the client delete does not raise `ANAMNESIS_EXPIRED` for the PENDING anamnesis that it expires, because the client is deleted.
2. AV-A2: a crash between the commit and `afterCommit` loses that e-mail. This is the same accepted risk as item 10 of section 4. A new producer (steps 8 and 9) must call `afterCommit` after its transaction.
3. AV-W1: the page behind the phone panel is not `inert`. `aria-modal` and the focus trap keep the screen reader and the keyboard in the panel. An `inert` page also hides the toast region, and the mark-all error toast shows while the panel is open.
4. AV-T1: the e2e no longer checks "the count is 0" after the click, because the shared seeded trainer gets notices from other specs and projects. It checks that the notice of the test leaves "Não lidos" and is resolved.

Gate on `b7153b1`:

- `pnpm lint`, `pnpm typecheck`, `pnpm build`: pass.
- `pnpm test`: API 922 passed (127 files). Web: 10 tests in 8 files that this branch does not change time out under load. A second run with `vitest run --maxWorkers=2` passes 1057 of 1057 (115 files).
- `pnpm test:int`: 378 passed, 1 failed. The failure is the known case of `authz-matrix.int.spec.ts` (`TENANT_OWNER` on `POST /v1/whatsapp/instance/connect` gets 403). It is not related to the notices.
- `pnpm test:bdd` against a local API: 63 scenarios and 491 steps passed.
- E2E against a local stack (`notices.spec.ts`, `notices-mail.spec.ts`, `anamnesis.spec.ts`; projects `desktop` and `chromium-mobile`): 6 passed and 1 skipped (the switch test runs only on `desktop`). A second run with `--repeat-each=2`: 11 passed and 2 skipped. No test used a lock.

## 4. Follow-ups (LOW findings and accepted risks)

1. AV-A3: in `apps/api/src/notices/notice-mail.jobs.ts:151` to `:167`, keep the claim when the error comes after the `DATA` command (or when the class of the error is not clear). Correct the class comment: the job can send a second e-mail. Also write a log and a metric when the delete of the claim fails, because then the retry finds the log row and the e-mail is lost.
2. AV-A4: in `apps/api/src/anamnesis/anamnesis-expiry.service.ts:50` to `:52`, add `NoticesService.raiseMany` that reads the recipients one time and upserts all the subjects with one statement (`INSERT ... SELECT unnest(...) ON CONFLICT ...`).
3. AV-A5: in `apps/api/src/anamnesis/anamnesis.service.ts:331` to `:346`, resolve with one UPDATE on `type = 'ANAMNESIS_EXPIRED' AND "clientId" = $1`, after `closePending`. This removes the read and the race with the expiry job.
4. AV-A6: add the index `notices ("tenantId", "userId", "updatedAt" DESC, "id" DESC)` and, for the purge, `notices ("tenantId", "updatedAt")`. Add a plan check to `test/int/db-indexes.int.spec.ts`.
5. AV-A7: move `MAIL_PORT` and `createMailPort` to a small `MailModule`. `AuthModule` and `NoticesModule` import it (`apps/api/src/notices/notices.module.ts:24`, `apps/api/src/auth/auth.module.ts:48`).
6. AV-A8 (rest): use `lastFourDigits` in step 8 or remove it. The comment "a follow-up adds the purge" in `prisma/migrations/20261206030000_notices_mail/migration.sql:11` is not true (the purge exists); do not edit the applied migration.
7. AV-W2: invalidate the `['notices']` queries after the anamnesis detail loads (`apps/web/src/features/anamnesis`).
8. AV-W3: let `PUT /v1/users/me` accept a body without `name` (additive contract change), or add a separate route for the switch. Then the switch sends only `urgentNoticeEmail` (`apps/web/src/features/account/NoticeEmailSettings.tsx:72`).
9. AV-W4: in `apps/web/src/features/clients/Tabs.tsx:225`, set `aria-controls` only on the selected tab.
10. Accepted (design of step 6): a crash between the commit of the claim and the SMTP send loses that e-mail. The 24-hour window then blocks the next e-mail of the same type.
11. Accepted (design of step 3): `NoticeRetentionService.deleteForMember` has no caller, because no code removes a tenant membership. A future member removal must call it in the same transaction (section 6 of `docs/implementation-plan.md`).
12. Accepted (plan section 4): any trainer of the tenant who opens the anamnesis resolves the notice of the tenant owner. Decide again with the "responsible trainer" rule.
