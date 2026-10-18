# PersonalLife: Implementation Plan

Source of truth for the product: `docs/arquitetura-crm-personal.md` (architecture v1.3, approved 2026-10-18, written in pt-BR; v1.0 was approved 2026-10-17).
This file records how the swarm builds that architecture. Write all code, comments, commits, and documents in STE English. Product text that the end user sees (UI, e-mails) is in pt-BR.

## 1. Stack and versions (frozen)

| Area       | Choice                                                                                                                                           |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Runtime    | Node 24, pnpm 10, Turborepo 2                                                                                                                    |
| Language   | TypeScript 5.9, ESM (`"type": "module"`) in packages; NestJS app compiles to CommonJS                                                            |
| API        | NestJS 11, `nestjs-zod` for DTOs, `@nestjs/swagger` 11                                                                                           |
| Database   | PostgreSQL 16, Prisma 7 with `@prisma/adapter-pg`, migrations in SQL, RLS                                                                        |
| Web        | Astro 7 (`output: 'static'`), React 19 islands, TanStack Router + TanStack Query, Zustand 5, Tailwind 4 (HSL tokens), Dexie 4, `@vite-pwa/astro` |
| Validation | Zod 4 in `@personallife/contracts` (single source for API and web)                                                                               |
| Auth       | argon2id, JWT (access 15 min, link session 30 days), opaque rotating refresh cookie, TOTP MFA                                                    |
| Telemetry  | OpenTelemetry (node + web), OTLP, pino JSON logs                                                                                                 |
| Tests      | Vitest 4, Supertest, Testcontainers (PostgreSQL), Cucumber.js (pt), Playwright, k6, Schemathesis                                                 |
| Infra      | Docker Compose (local), Fly.io (`gru`), PgBouncer, WAL-G backups, OTel Collector, GitHub Actions                                                 |

Do not upgrade a major version without a note in this file.

## 2. Package map and ownership

| Path                   | Package                        | Content                                                                                            |
| ---------------------- | ------------------------------ | -------------------------------------------------------------------------------------------------- |
| `packages/config`      | `@personallife/config`         | Shared tsconfig and ESLint flat config                                                             |
| `packages/contracts`   | `@personallife/contracts`      | Zod schemas, enums, DTO types. **Frozen.** Change only with an additive edit and a note in the PR. |
| `packages/authz`       | `@personallife/authz`          | Permission catalogue, system roles, link scopes. **Frozen.**                                       |
| `packages/assessments` | `@personallife/assessments`    | Pure calculation functions (JP7 + Siri), reference tests                                           |
| `packages/telemetry`   | `@personallife/telemetry`      | OpenTelemetry setup for node and browser, attribute scrubber                                       |
| `packages/api-client`  | `@personallife/api-client`     | Typed HTTP client generated from the OpenAPI document                                              |
| `prisma/`              | (root)                         | `schema.prisma`, `prisma.config.ts`, migrations (SQL with RLS and partial indexes), seeds          |
| `apps/api`             | `@personallife/api`            | NestJS modular monolith (section 7)                                                                |
| `apps/web`             | `@personallife/web`            | Astro PWA with three React islands: `/app`, `/admin`, `/l/:token`                                  |
| `tests/behavior`       | `@personallife/tests-behavior` | Gherkin features (`# language: pt`) and steps against the API                                      |
| `tests/e2e`            | `@personallife/tests-e2e`      | Playwright                                                                                         |
| `tests/load`           | `@personallife/tests-load`     | k6 scenarios                                                                                       |
| `tests/exploratory`    | (docs)                         | Charters and session reports                                                                       |
| `infra/`               | (root)                         | Docker Compose, Dockerfiles, Fly configs, OTel Collector config, backup scripts                    |
| `.github/workflows`    | (root)                         | CI pipeline (section 11.2)                                                                         |

## 3. Conventions

- **Imports between workspace packages** use the package name (`@personallife/contracts`). Build packages before the apps (`turbo` does this).
- **Errors**: every API error is RFC 9457 Problem Details with a `code` from `ErrorCode` in contracts. Never swallow an error. Log the technical detail, continue with reduced function, and emit a telemetry event.
- **Authorization**: every route has `@RequirePermission(...)` or `@RequireLinkScope(...)` or `@Public()`. A route without one is denied by the global guard. Ownership checks live in a policy class for each resource.
- **Tenancy**: every tenant table has `tenantId`. The Prisma extension in `apps/api/src/tenancy` sets `app.tenant_id` inside a transaction. Integration tests prove the RLS isolation on every table.
- **Idempotency**: `POST /v1/link/sessions`, `POST /v1/link/sessions/:id/sets`, and `POST /v1/clients/:id/sessions` accept `Idempotency-Key`. Client-generated UUIDs make the writes idempotent.
- **Prisma models** use `@@map` snake_case table names. Column names stay camelCase (the RLS SQL in the plan uses `"tenantId"`).
- **Colors** in the web app are HSL design tokens in `apps/web/src/styles/tokens.css`. New components change only the hue.
- **i18n**: all user-facing strings in `apps/web/src/i18n/pt-BR.ts`. No hardcoded UI strings.
- **Tests**: Vitest everywhere. Integration tests start PostgreSQL with Testcontainers; they never use a fixed port. Each test file gets its own database created from a template.
- **Commits**: Conventional Commits in STE English. One feature, one commit. Branch names: `feature/<slice>`.
- **No personal data in logs or telemetry** (RC05): no name, phone, e-mail, PIN, token, or answers.

## 4. Build waves

Each wave runs its agents in parallel, each in its own git worktree under `/home/gsilveira/projects/personal-crm-wt/<branch>` on a `feature/*` branch cut from `develop`. The orchestrator merges each branch into `develop` with `--no-ff`, runs the gate, and merges `develop` into `main` with a tag at the end of the MVP.

### Wave 0 (done by the orchestrator)

Monorepo root, `@personallife/config`, `@personallife/contracts`, `@personallife/authz`, this plan.

### Wave 1: foundation (phase 0 of the roadmap)

| Branch                        | Scope                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `feature/assessments-package` | `packages/assessments` (JP7 + Siri with the reference test of section 8.1, property tests), `packages/telemetry` (node + web SDK setup, scrubber), `packages/api-client` (generator script from OpenAPI + hand-written fetch wrapper with `traceparent` and `Idempotency-Key`)                                                                                                                                                                                                                                                                                                                                                               |
| `feature/api-foundation`      | `prisma/` (full schema of section 8, SQL migrations with RLS on every tenant table, partial unique indexes, seeds: system roles, platform admin, platform config, anamnesis template, posture checklist, exercise import script), `apps/api` core: `common` (Problem Details filter, Zod pipe, idempotency interceptor, health), `tenancy`, `auth` (register, login, refresh, logout, MFA, password reset), `authz` (guards, policies, permission matrix test), `users`, `audit`, `magic-links` core (create, revoke, unlock with PIN lock, consent, link session guard, manifest), telemetry interceptor, Swagger, integration test harness |
| `feature/web-foundation`      | `apps/web` shell: Astro config, PWA, Tailwind tokens, three islands with routers, `authStore`, `linkSessionStore`, `syncStore`, `uiStore`, outbox in Dexie, TanStack Query client, login page, MFA page, link unlock page, consent page, layout and navigation, i18n dictionary, Web Vitals and fetch telemetry                                                                                                                                                                                                                                                                                                                              |
| `feature/infra-ci`            | `infra/` (Docker Compose with Postgres 16, PgBouncer, OTel Collector, Redis optional; Dockerfiles; `fly.*.toml` for api, db, collector; WAL-G backup and restore-test scripts; `postgres_exporter`), `.github/workflows` (lint, typecheck, unit, integration, BDD, build, preview, e2e, k6, nightly fuzzing, CodeQL, gitleaks, OpenAPI diff), `tests/behavior`, `tests/e2e`, `tests/load`, `tests/exploratory` harnesses with one smoke scenario each, root `README.md`                                                                                                                                                                      |

### Wave 2: features (phases 1 to 5)

| Branch                     | Scope                                                                                                                                                                                                                                                                                                                                        |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `feature/clients`          | API module `clients` (CRUD, modality history, PIN, entitlements, plan limit RN36/37, LGPD export and delete) + web `/app/clients` pages + tests + BDD features                                                                                                                                                                               |
| `feature/anamnesis`        | API module `anamnesis` (templates versioned, request + link, envelope encryption of answers, audit on read, RN38 alert, expiry job) + web trainer pages + client form on `/l/:token` + tests                                                                                                                                                 |
| `feature/assessments`      | API modules `entitlements` guard, `assessments` (skinfold with `@personallife/assessments`, posture, evolution), `media` (pre-signed upload, S3-compatible) + web trainer pages with live preview + client "Avaliações" tab + tests                                                                                                          |
| `feature/exercises-sheets` | API modules `exercises` (library + tenant, import seed run), `workout-sheets` (CRUD, activate with archive in one transaction, duplicate, history) + web sheet builder + tests                                                                                                                                                               |
| `feature/client-page`      | API module `training-logs` (sessions, sets, next workout, modality validation RN25, progress, dashboard) + `GET /link/sheet`, `/link/history`, `/link/sessions*` + web client page (workout of the day, set controls, rest timer, offline outbox sync, install prompt, history) + trainer in-person session form + trainer dashboard + tests |
| `feature/admin-console`    | API module `admin` (tenants, plan change, access with reason, platform users, config, exercise library manage, audit query) + web `/admin` pages + tests                                                                                                                                                                                     |

Rules for wave 2 agents:

- Do not edit `apps/api/src/app.module.ts` or the web route index files. Export your module and your route tree; the orchestrator wires them. Put your module registration instructions in your final report.
- `prisma/schema.prisma` is complete after wave 1. If you need a column, add it with an additive migration named `<timestamp>_<slice>_<change>` and say so in your report.
- Use the contracts as they are. If a contract is wrong, fix it additively and say so in your report.

### Wave 3: integration, review, release

Orchestrator wires modules and routes, runs the full gate, runs the adversarial review (architecture, security, accessibility), fixes findings, updates docs, merges `develop` into `main`, and tags `v0.1.0`.

## 5. Quality gate

```
pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm test:int && pnpm test:bdd
```

E2E and load tests run in CI against the preview or staging environment.

## 6. Decisions made during implementation

- 2026-10-17: Prisma schema and migrations live at the repository root (`prisma/`), as the architecture says. `apps/api` owns the generated client (`apps/api/src/generated/prisma`) and the tenancy extension.
- 2026-10-17: The exercise taxonomy (muscles, equipment, category, level, force, mechanic) uses fixed enums in contracts, mapped from the CC0 base during import.
- 2026-10-17: Plan limits live in a `PlatformConfig` row (`key = 'default'`, JSON value) and are editable by the admin (RN37).
- 2026-10-17 (api-foundation): `prisma/` is a workspace package (`@personallife/prisma`) that owns the Prisma CLI, the migrations, and the seeds. Reason: pnpm does not hoist, so `prisma.config.ts` and the seeds cannot resolve their imports from the repository root. It is tooling, not a library; the API imports only the generated client.
- 2026-10-17 (api-foundation): `apps/api` compiles to CommonJS with `module: NodeNext`; Node 24 loads the ESM workspace packages with `require(esm)`. Vitest uses `unplugin-swc` for the decorators. Scripts that boot Nest run from `dist` (`tsx` emits no decorator metadata).
- 2026-10-17 (api-foundation): Consent is a table (`Consent`) with one row for each acceptance, plus the cache `Client.consentAt` and `Client.consentTermsVersion`. A new `termsVersion` in the platform config asks the client again.
- 2026-10-17 (api-foundation): RLS. Strict tables use `"tenantId" = app_tenant_id()`. Tables with a nullable `tenantId` read platform rows too (`IS NULL OR =`); their writes are strict. `memberships` also opens to `app.user_id`, so the login reads the memberships of one user without a tenant. `audit_logs` and `idempotency_keys` match the context with `IS NOT DISTINCT FROM` (platform rows when no tenant is set). `resolve_magic_link(hash)` is the only RLS-free lookup (SECURITY DEFINER, owned by `personallife_admin`).
- 2026-10-17 (api-foundation): Crypto. argon2id (19 MiB, t=2) for passwords and PINs; RS256 JWTs with `jose` (keys in `JWT_PRIVATE_KEY` and `JWT_PUBLIC_KEY`); AES-256-GCM with a master key (`MASTER_KEY`) that wraps one data key for each tenant (`TenantDataKey`) and encrypts the MFA secrets; SHA-256 for the opaque tokens.
- 2026-10-17 (api-foundation): A platform user without MFA gets `403 MFA_REQUIRED` with an `mfaToken` extension member on login; the token opens only the MFA setup routes. `ACCOUNT_LOCKED` was added to `ErrorCode` (additive).
- 2026-10-17: The API starts OpenTelemetry through `@personallife/telemetry/node` (scrubber and Prisma instrumentation). The web app keeps its own light HTTP client and OTLP-logs telemetry in `apps/web/src/services/`: the client page must stay small, and the local client has the silent refresh. `@personallife/api-client` stays the typed endpoint catalogue that CI compares with the OpenAPI document.
- 2026-10-17: The migration runner is a member of `personallife_admin` (compose, CI, Fly). A migration must never revoke the privileges of that role on `_prisma_migrations`.
- 2026-10-17 (wave 3, HITL): scheduled jobs use pg-boss in the API process (anamnesis expiry, LGPD anonymization, idempotency purge). All HIGH and MEDIUM review findings are fixed before `v0.1.0`; A10 and A14 are follow-ups.
- 2026-10-17 (wave 3): the CI action `start-api` runs the dev seed and sets `THROTTLE_AUTH_LIMIT=1000` for the BDD suite. Shared BDD steps live in `tests/behavior/src/steps/common.steps.ts`. Each e2e test creates its own client (`tests/e2e/tests/support/api.ts`).
- 2026-10-17 (wave 3, jobs-runner, finding A6): pg-boss `12.37.1` (exact pin; Node 22.12 or later, PostgreSQL 13 or later) runs in the API process. Its schema is `pgboss`.
  - The API role `personallife_app` has no CREATE privilege. Thus, the migration `20261017130000_jobs-runner_pgboss_schema` creates the schema, owned by the migration role, with `USAGE` and default privileges (DML, sequences, functions) for `personallife_app`.
  - The deploy step `db:jobs:install` (`apps/api/src/scripts/install-jobs-schema.ts`) runs with `DATABASE_URL_MIGRATE` after `prisma migrate deploy`. It installs or migrates the pg-boss objects (`migrate: true`, `createSchema: false`) and grants them again to `personallife_app`. Reason: pg-boss owns the upgrade of its own tables; a copy of its SQL in a Prisma migration must change at each pg-boss upgrade.
  - The API starts pg-boss with `migrate: false`. If the schema is missing or old, pg-boss refuses to start, and the API continues without jobs (error log and the metric `personallife.jobs.runtime_errors`).
  - Callers of the deploy step: `db:release` (the Fly release command), `.github/actions/start-api`, and `infra/scripts/dev.sh migrate`.
  - pg-boss uses only transaction-level advisory locks and no LISTEN/NOTIFY (`useListenNotify` is off). Thus, it works through PgBouncer in transaction mode.
- 2026-10-17 (wave 3, jobs-runner): each job type has three queues: `<type>` (the primary job, policy `exclusive`, sent by the cron), `<type>.tenant` (one child job for each tenant, policy `exclusive`), and `<type>.dlq`.
  - The child job has the singleton key `<type>:<tenantId>:<window>` (`platform` for the rows without a tenant) and a job id that is a UUID from this key. Thus, a second fan-out in the same window inserts nothing.
  - The window is the UTC hour for `anamnesis.expire` and the UTC day for `clients.anonymize` and `idempotency.purge`. A cron that is more frequent than the window does not run a tenant two times in the window. To run again by hand, give a new window label.
  - Only transient errors are retried (`apps/api/src/jobs/job-errors.ts`: lost connections, pool and transaction timeouts, serialization failures, deadlocks), with `JOBS_RETRY_LIMIT` and an exponential backoff. All other errors, and the last failed attempt, go to `<type>.dlq` at once. Each outcome writes the metric `personallife.jobs.runs` (`job.type`, `job.kind`, `job.outcome`). Logs and job outputs keep only the error name and codes, never the message (RC05).
  - `JOBS_ENABLED` defaults to `true`, but to `false` when `NODE_ENV=test`. The integration test of a module that needs jobs sets it to `true`.
  - `apps/api/src/scripts/anonymize-deleted-clients.ts` now only sends the primary job `clients.anonymize`.

## 7. Patch 1: exercise media (architecture v1.3)

Source: section 15 of `docs/arquitetura-crm-personal.md` (RN36 to RN42), and sections 8.3 and 15.2.1 (RepDB). The branch `feature/exercise-media-foundation` froze the shared contracts. The four slices below build on them in parallel.

### 7.1 Frozen contracts

Change these items only with additive edits and a note in the pull request.

| Area       | Item                                                                                                                                                                                                           | Location                                    |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Enums      | `MediaKind`, `MediaStatus`; `ExerciseForce` gets `DYNAMIC`                                                                                                                                                     | `packages/contracts/src/enums.ts`           |
| Limits     | `MAX_MEDIA_PER_EXERCISE` (6), `MEDIA_LIMITS`, `STORAGE_QUOTA_BYTES_BY_PLAN` (binary units), `MEDIA_CAPTION_MAX_LENGTH`                                                                                         | `packages/contracts/src/exercise-media.ts`  |
| RepDB      | `REPDB_SOURCE`, `REPDB_LICENSE`, `REPDB_ATTRIBUTION`                                                                                                                                                           | same file                                   |
| DTOs       | `ExerciseMedia`, `ResolvedExerciseMedia`, `ExerciseMediaListResponse`, `ExerciseMediaVariants`, `StoredMediaVariants`, `MediaFailReason`, `MediaOwner`                                                         | same file                                   |
| Requests   | `CreateExerciseMediaUploadRequest` (with `rightsConfirmed: true`, RN42), `CreateExerciseMediaUploadResponse`, `AddYoutubeMediaRequest`, `ReorderExerciseMediaRequest`, `TenantStorageUsage`                    | same file                                   |
| Rules      | `resolveExerciseMedia`, `resolveExerciseMediaWithOwner` (RN38), `parseYoutubeId`, `toPublicVariants`, `variantsBytes`                                                                                          | same file                                   |
| Exercise   | `Exercise` gets `nameEn`, `tips`, `tags`, `met`, `isUnilateral` (with defaults). `SaveExerciseRequest` gets optional `tips`, `tags`, `isUnilateral`. `mediaUrl` stays until the contract phase (section 15.8). | `packages/contracts/src/exercises.ts`       |
| Sheet      | Each exercise of `SheetWithExercises` gets `media: ResolvedExerciseMedia[]` (default `[]`)                                                                                                                     | `packages/contracts/src/sheets.ts`          |
| Errors     | `MEDIA_LIMIT_REACHED`, `STORAGE_QUOTA_EXCEEDED`                                                                                                                                                                | `packages/contracts/src/common.ts`          |
| Permission | `exercise-media:write` for `TENANT_OWNER` and `TRAINER` (RN39)                                                                                                                                                 | `packages/authz`                            |
| Database   | Table `exercise_media` (model `ExerciseMedia`), new `exercises` columns, migration `20261018000000_exercise-media-foundation_exercise_media`                                                                   | `prisma/`                                   |
| Storage    | `ObjectStoragePort` with the buckets `private`, `raw`, and `public`                                                                                                                                            | `apps/api/src/media/object-storage.port.ts` |
| Keys       | `rawMediaKey`, `publicMediaKey`, `publicMediaUrl`, `bucketOfKey`, `assertKeyOfBucket`                                                                                                                          | `apps/api/src/media/media-keys.ts`          |
| Job        | `MEDIA_PROCESS_JOB` (`media.process`), `MEDIA_PROCESS_QUEUES`, `MediaProcessJobData` (`{ mediaId, tenantId }`), `mediaProcessJobKeys`, `parseMediaProcessData`                                                 | `apps/api/src/jobs/job-definitions.ts`      |
| Config     | `MEDIA_RAW_BUCKET`, `MEDIA_PUBLIC_BUCKET`, `MEDIA_PUBLIC_BASE_URL`, `FFMPEG_PATH`, `MEDIA_RAW_RETENTION_DAYS`, `MEDIA_DELETED_RETENTION_DAYS`, and the computed `mediaPublicBaseUrl`                           | `apps/api/src/config/app-config.ts`         |

Data rules that all slices obey:

- `ExerciseMedia.variants` holds `StoredMediaVariants`: keys in the public bucket, not URLs. The API converts them with `toPublicVariants(stored, (key) => publicMediaUrl(config.mediaPublicBaseUrl, key))`.
- `ExerciseMedia.bytes` is the sum of the variant bytes. The worker writes it. The quota is `SUM(bytes)` of the items of the tenant that are not deleted.
- `ExerciseMedia.failReason` holds only `MediaFailReason` codes. The PWA shows the pt-BR text.
- `processedAt` is the time of READY or FAILED. The raw original is deleted `MEDIA_RAW_RETENTION_DAYS` later, and `rawKey` becomes null.
- `deletedAt` is the soft delete. The public objects are deleted `MEDIA_DELETED_RETENTION_DAYS` later, only when no other item has the same `sha256`.
- RLS of `exercise_media` is the rule of `exercises`. A tenant reads platform rows and its own rows, and writes only its own rows. Platform rows are written through the admin connection (`PlatformPrisma`).

### 7.2 Slices

| Branch                       | Scope                                                                                                                                                                                                                                                                                                      |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `feature/repdb-library`      | `prisma/seeds/exercises-repdb.ts`: pinned commit, license copy in `prisma/seeds/licenses/repdb-free-v1.0.md`, field mapping to `Exercise` (upsert by `(source, sourceId)`), platform `ExerciseMedia` rows with `REPDB_*` values and `sourceCommit`, the originals in the raw bucket, then `media.process`. |
| `feature/media-worker`       | The handler of `media.process` (sharp, ffmpeg, content check, EXIF removal, no upscale for RepDB), the `worker` process group (`dist/worker.js`), the queue creation, and a scheduled sweep (stuck items, raw retention, purge of deleted items).                                                          |
| `feature/exercise-media-api` | The routes of section 15.6 in the `exercises` module (tenant) and the `admin` module (platform), RN36 to RN42, the quota, and the `media` list of `GET /v1/link/sheet` and of the sheet routes (`toSheetExerciseDto` in `apps/api/src/exercises/exercise.mapper.ts`).                                      |
| `feature/exercise-media-web` | The "Mídia" section of the exercise screen, the "Como fazer" bottom sheet of the client page, the thumbnails in the sheet builder, the offline cache `exercise-media` (section 15.5), the RepDB credit, and the CSP for `youtube-nocookie.com`.                                                            |

Rules for the slice agents:

- Do not edit `apps/api/src/app.module.ts` or the web route index files.
- Use `resolveExerciseMedia` for RN38 in the API and in the PWA. Do not write a second copy.
- Send `media.process` with `mediaProcessJobKeys(mediaId)` as the job id and the singleton key.
- Write a public object only through `ObjectStoragePort.putObject({ bucket: 'public', ... })`. The port refuses a key that is not `ex/{sha256}/{variant}.{ext}`.

### 7.3 Decisions made during patch 1

These decisions add to section 15 of the architecture or change a detail of it. The HITL approved the scope on 2026-10-18.

| Topic                | Decision                                                                                                                                                                                                                                                                                                     |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| pt-BR translation    | Agents translated the 643 RepDB exercises (name, description, instructions, tips) from English. The overlay is `prisma/seeds/data/repdb-ptbr.json`, keyed by RepDB id. The repository is private. Do not publish the file as a dataset (RepDB term 3). A professional reviews the text in the admin console. |
| Exercise description | `exercises.description` (migration `20261018010000_repdb-library_exercise_description`) stores the pt-BR description. `body_part`, `goals`, and `variation_group` of RepDB are not stored (follow-up R-A14).                                                                                                 |
| Two import steps     | `pnpm db:seed` imports the text (`prisma/seeds/exercises-repdb.ts`). The image import is the API script `pnpm --filter @personallife/api media:import-repdb`, because the `prisma` package cannot use the storage port. Section 15.2.1 of the architecture names one script; the result is the same.         |
| Old library          | The seed of `gugeldev/exercicios-bd-ptbr` is removed. Development databases that have its rows keep them.                                                                                                                                                                                                    |
| ffmpeg               | The production image installs `ffmpeg` with `apk` (the image is Alpine). Local runs and tests use the `ffmpeg-static` dev dependency through `FFMPEG_PATH`.                                                                                                                                                  |
| Job roles            | `JOBS_ROLE`: `api` runs the scheduled tenant jobs, `worker` runs `media.process` and the media sweeps, `all` runs both (local development). `dist/worker.js` always uses `worker`. `fly.api.toml` sets `api` for the `app` process group.                                                                    |
| Job payload          | `media.process` carries `{ mediaId, tenantId }`, because RLS shows a tenant row only inside its tenant context.                                                                                                                                                                                              |
| Quota                | The quota counts the `bytes` of the items of the tenant that are not deleted and not FAILED. A PENDING or PROCESSING item counts its declared size. A tenant has at most `MEDIA_MAX_IN_FLIGHT_PER_TENANT` (default 10) items in PENDING or PROCESSING (`409 MEDIA_LIMIT_REACHED`, `reason: IN_FLIGHT`).      |
| Error status         | `MEDIA_LIMIT_REACHED` and `STORAGE_QUOTA_EXCEEDED` use HTTP 409, like `PLAN_LIMIT_REACHED`.                                                                                                                                                                                                                  |
| Raw objects          | The worker deletes the raw object of a FAILED item at once. The API deletes the raw object of a deleted item that is not READY at once. The sweeps delete late uploads after the signed URL time plus 60 minutes. A PENDING item with no upload becomes FAILED (`UPLOAD_MISSING`).                           |
| Public bucket        | Anonymous `GetObject` only, no `ListBucket` (RepDB term 3), CORS for the web origin. Runbook: `infra/fly/README.md` section 8. Local compose uses MinIO community images (`pgsty/minio`).                                                                                                                    |
| CSP                  | `CSP_MEDIA_SRC` (origin of `MEDIA_PUBLIC_BASE_URL`) and `CSP_UPLOAD_SRC` (origin of the S3 endpoint). With `CSP_REQUIRE_MEDIA_ORIGINS=true`, the web container does not start without them. The deploy value uses the domain of the product (`media.personallife.com.br`).                                   |
| OpenAPI              | `common/zod-dto.ts` changes nullable scalars to the OpenAPI 3.0 form. Use it in place of `createZodDto` from `nestjs-zod` (an ESLint rule enforces this).                                                                                                                                                    |

### 7.4 Follow-ups after `v0.2.0`

Patch 2 (section 8) includes all these items, except the last one:

- R-A12 (copied logic) and R-A13 (long functions) of `docs/reviews/2026-10-18-patch1-adversarial-review.md`.
- R-A14: store `body_part`, do not store `goals` (HITL decision 2026-10-18).
- Preview apps run the API with `NODE_ENV=production`, so they need the S3 media settings and the worker. Patch 2 adds `MEDIA_ENABLED=false`.
- The search of exercise names does not ignore accents (it needs `unaccent` and a migration).
- `SheetBuilder.test.tsx` ("builds a draft with two workouts") failed one time in a parallel run (timing of the IndexedDB draft).
- A pending item with no upload can stay up to about 80 minutes with the hourly sweep cron.
- Contract phase of section 15.8: remove `Exercise.mediaUrl` in a later migration. Not in patch 2.

## 8. Patch 2: service plans, e-mail, and operations (architecture v1.4)

Source: section 16 of `docs/arquitetura-crm-personal.md` (RN43 to RN48), section 8.3 (`body_part`), and the HITL decisions of 2026-10-18 (section 14, items 30 to 37). The tag is `v0.3.0`. The branch `feature/patch2-foundation` froze the shared contracts. The slices of wave A build on them in parallel.

### 8.1 Frozen contracts

Change these items only with additive edits and a note in the pull request.

| Area          | Item                                                                                                                                                                                                                                                                                                                           | Location                                         |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------ |
| Enums         | `BodyPart` (9 RepDB values), `ServicePlanPeriod`, `DEFAULT_PLAN_PRICES` (centavos; `FREE` = 0, the others `null`)                                                                                                                                                                                                              | `packages/contracts/src/enums.ts`                |
| Exercise      | `Exercise.bodyPart` (default `null`), `SaveExerciseRequest.bodyPart` (absent = keep), `ListExercisesQuery.bodyPart`                                                                                                                                                                                                            | `packages/contracts/src/exercises.ts`            |
| RepDB         | `MappedRepdbExercise.bodyPart`; `mapRepdbExercise` maps `body_part` and reports an unknown value. `goals` and `variation_group` are not stored.                                                                                                                                                                                | `packages/contracts/src/repdb-mapping.ts`        |
| Prices        | `PriceCents`, `PlanPrices`, `PlatformConfig.planPrices` (default `DEFAULT_PLAN_PRICES`), `UpdatePlatformConfigRequest` (absent `planPrices` = keep), `PlatformPlanCatalog`                                                                                                                                                     | `packages/contracts/src/admin.ts`                |
| Service plans | `ServicePlan`, `CreateServicePlanRequest`, `UpdateServicePlanRequest`, `ListServicePlansQuery`, `ServicePlanPage`, `ClientServicePlan`, `ClientServicePlanHistory`, `AssignClientServicePlanRequest`, `CLIENT_SERVICE_PLAN_TIME_ZONE`                                                                                          | `packages/contracts/src/service-plans.ts`        |
| Jobs panel    | `AdminJobState`, `AdminQueueKind`, `AdminJobCounts`, `AdminQueueSummary`, `AdminJobsOverview`, `ListAdminJobsQuery`, `AdminJob`, `AdminJobPage`, `AdminJobDetail`, `AdminJobActionRequest`, `AdminJobActionResponse`, `RunPrimaryJobRequest`, `RunPrimaryJobResponse`, `ADMIN_JOB_REDACTED_KEY`, `ADMIN_JOB_PAYLOAD_MAX_BYTES` | `packages/contracts/src/admin-jobs.ts`           |
| Auth          | `RegisterAccepted` (202), `ConfirmRegistrationRequest`. Not additive: the register answer changes from `TokenResponse` to `RegisterAccepted` (HITL decision, S8). The auth slice changes `api.auth.register`.                                                                                                                  | `packages/contracts/src/auth.ts`                 |
| Errors        | `REGISTRATION_TOKEN_INVALID`, `SERVICE_PLAN_IN_USE`, `SERVICE_PLAN_INACTIVE`, `JOB_STATE_CONFLICT`, `MEDIA_DISABLED`                                                                                                                                                                                                           | `packages/contracts/src/common.ts`               |
| Permissions   | `service-plan:read`, `service-plan:write` (`TENANT_OWNER`, `TRAINER`); `platform:jobs:read`, `platform:jobs:manage` (`PLATFORM_ADMIN`)                                                                                                                                                                                         | `packages/authz`                                 |
| API client    | `api.auth.registerConfirm`, `api.platform.plans`, `api.servicePlans.*`, `api.admin.jobsOverview`, `jobs`, `job`, `retryJob`, `cancelJob`, `runPrimaryJob`; `api.admin.updateConfig` takes `UpdatePlatformConfigRequest`                                                                                                        | `packages/api-client/src/endpoints.ts`           |
| Database      | Enums `BodyPart`, `ServicePlanPeriod`; `exercises.bodyPart`; tables `pending_registrations`, `service_plans`, `client_service_plans` (RLS strict, one current plan for each client); role permissions. Migration `20261018020000_patch2-foundation`.                                                                           | `prisma/`                                        |
| Job           | `AUTH_MAIL_JOB` (`auth.mail`), `AUTH_MAIL_QUEUES`, `AUTH_MAIL_KINDS`, `AuthMailJobData` (`{ kind, subjectId }`), `authMailJobKeys` (15-minute window), `parseAuthMailData`, `EventJobQueues`                                                                                                                                   | `apps/api/src/jobs/job-definitions.ts`           |
| Config        | `MAIL_TRANSPORT` (`log`, `smtp`), `MAIL_SMTP_URL`, `MAIL_FROM`, `REGISTRATION_TTL_HOURS`, `MEDIA_ENABLED`, `JOBS_CRON_REGISTRATIONS_PURGE`                                                                                                                                                                                     | `apps/api/src/config/app-config.ts`              |
| Config read   | `EffectivePlatformConfig.planPrices`                                                                                                                                                                                                                                                                                           | `apps/api/src/common/platform-config.service.ts` |

Data rules that all slices obey:

- Money is an integer in centavos (BRL). The PWA formats it with `Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })`.
- A job payload holds ids only. Never put an e-mail address, a token, or a name in `pgboss.job`.
- `client_service_plans` keeps copies of `priceCents` and `period`. A plan change does not change them.
- `pending_registrations` holds personal data (e-mail and name). The daily purge deletes the expired rows.

### 8.2 Slices (wave A)

| Branch                          | Scope                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `feature/exercise-search`       | `bodyPart` in the seed import and the admin import, the save and the filter of the exercise routes, the body part filter and label of the PWA. A migration for `unaccent` and a search that ignores accents in `name` and `nameEn`.                                                                                                                                                                                                       |
| `feature/auth-email`            | S8: register (202, fixed floor, pending registration), confirm, the notice e-mail, `forgotPassword` through `auth.mail`. The SMTP transport (nodemailer), the pt-BR e-mail templates (`<table>`, inline CSS), the `auth.mail` worker, the scheduled purge of pending registrations, `startFromTrainer` with the write policy. The PWA register and confirm pages. `infra/fly/fly.mailpit.toml`. The test helpers that register a trainer. |
| `feature/platform-plan-prices`  | `PUT /v1/admin/config` with `UpdatePlatformConfigRequest`, the price fields of the admin config page, `GET /v1/platform/plans` in a new module, and a read-only plan page in the trainer settings.                                                                                                                                                                                                                                        |
| `feature/trainer-service-plans` | A new `service-plans` API module (service, repository, policy class), the client plan routes, the LGPD export of the client plans, and the PWA pages: the plan list and form, and a "Plano" tab on the client page.                                                                                                                                                                                                                       |
| `feature/admin-jobs-panel`      | The routes of section 16.3 in a new controller of the `admin` module, the redaction and the size limit of payloads, the audit rows, and the "Jobs" page of the admin console.                                                                                                                                                                                                                                                             |
| `feature/media-ops`             | `MEDIA_ENABLED=false` (the media routes answer 503 `MEDIA_DISABLED`; the worker and the S3 adapter do not start), the preview workflow, and `media.sweep-pending` every 15 minutes with 15-minute windows.                                                                                                                                                                                                                                |
| `bugfix/shared-device-session`  | `workoutSessionStore` keeps one session for each link session, so client B does not overwrite the local workout state of client A.                                                                                                                                                                                                                                                                                                        |
| `bugfix/csp-theme-hash`         | The build calculates the SHA-256 hash of the inline theme script of `Base.astro`. The nginx CSP adds it to `script-src`. `tests/infra` checks it.                                                                                                                                                                                                                                                                                         |
| `bugfix/sheetbuilder-flake`     | Find the cause of the timing problem of `SheetBuilder.test.tsx` and fix it.                                                                                                                                                                                                                                                                                                                                                               |

Wave B, after the merge of wave A: `refactor/copied-logic` (A10, R-A12) and `refactor/long-functions` (A14, R-A13). Wave C: the adversarial review, the fixes of all HIGH and MEDIUM findings, the docs, and the tag `v0.3.0`.

Rules for the slice agents:

- Do not edit `apps/api/src/app.module.ts` or the web route index files (`apps/web/src/routes/*.tsx`). Tell the orchestrator what to wire.
- Change `packages/contracts`, `packages/authz`, and `packages/api-client` only with additive edits, and write each edit in the report.
- Each new tenant table needs a fixture in `apps/api/test/int/rls-isolation.int.spec.ts`. Each new route needs a row in the authz matrix test.
- Send `auth.mail` with `authMailJobKeys(data, now)` as the job id and the singleton key.

### 8.3 Decisions made during patch 2

- 2026-10-18 (HITL): `personallife.com.br` is the final domain. The infra files and the docs do not call it an example any more.
- 2026-10-18 (HITL): Mailpit receives the e-mails in local runs, in tests, and in production. In production it is a private Fly app. When the first trainer arrives, the Mailpit relay sends the e-mails to a real SMTP provider.
- 2026-10-18 (foundation): the `auth.mail` job makes the tokens itself, so the payload holds ids only. The test helpers plant a known token hash in `pending_registrations` and then call the confirm route.
- 2026-10-18 (foundation): the body part and the accent search are one slice (`feature/exercise-search`), because both change the exercise search code.
- 2026-10-18 (auth-email): `auth.mail` runs in the job runner of the API process. A feature module registers an event job in `EventJobs` (`apps/api/src/jobs/event-jobs.ts`, no dependencies, so there is no import cycle with `JobsModule`). `JobsService` creates its queues (`configureEventQueues`), runs it through `runJob`, and attaches its pg-boss client for the sends. When the job runner does not run, the send fails with `JobsUnavailableError`: the route still answers 202, and the API logs an error and increments `personallife.auth.mail_enqueue_failures`.
- 2026-10-18 (auth-email): a second sign-up of the same e-mail keeps the id of the pending row (the 15-minute window of `auth.mail` stays for each person) and replaces the data (the last sign-up wins). The token of an expired row is removed before the new expiry.
- 2026-10-18 (auth-email): the SMTP adapter maps an SMTP 4xx reply and a lost connection (`ECONNECTION`, `ETIMEDOUT`, `ESOCKET`, `EDNS`) to `TransientJobError`. An SMTP 5xx reply and all other errors are permanent (`MailDeliveryError`, dead-letter queue at once). The errors keep only the codes, never the server message.
- 2026-10-18 (auth-email): CI uses no Mailpit. The unit tests of the SMTP adapter use a small SMTP server in the test process (4xx, 5xx, and a refused connection). The integration tests and the BDD suite use the `log` transport or a `MAIL_PORT` fake, and plant the token hash. Local runs use the Mailpit of the compose file (`MAIL_TRANSPORT=smtp` in `apps/api/.env.example`). Production uses the private Fly app `personallife-mailpit` (`infra/fly/fly.mailpit.toml`).
- 2026-10-18 (HITL, wave C, `bugfix/signup-hardening`): the sign-up form asks only for the name and the e-mail. The confirmation page asks for the password. Not additive (approved by the HITL): `RegisterTrainerRequest` has no `password`, and `acceptedTermsVersion` has `.max(32)`. `ConfirmRegistrationRequest` has `password` (the `Password` rule). Additive: `RegistrationPreviewRequest`, `RegistrationPreview`, `TERMS_VERSION_MISMATCH`, and `api.auth.registerPreview`. The migration `20261018040000_signup-hardening_pending_registrations` drops `pending_registrations.passwordHash` and adds `previousTokenHash`.
- 2026-10-18 (signup-hardening): the register route does no argon2 work. The floor is 400 ms. Measure (the work only, 25 parallel requests, with argon2 logins at the same time): a new e-mail p99 64 ms, max 67 ms; a known e-mail p99 17 ms, max 17 ms. The floor is about 6 times the slower path. The integration test checks that the two paths have the same body, the same headers, and less than 150 ms of difference.
- 2026-10-18 (signup-hardening, P2-S1): a second sign-up of an open row changes nothing. It only sends `auth.mail` again, so a new e-mail goes out in a new 15-minute window. Only an expired row takes the new data and a new expiry. This replaces the decision "the last sign-up wins".
- 2026-10-18 (signup-hardening, P2-A5): a token cannot be recovered from its hash. Thus each confirmation e-mail has a new token, and the row keeps the hash of the earlier token in `previousTokenHash`. The two most recent links work. A third e-mail makes the first link invalid. A failed send makes the earlier token current again (the token before it is lost). The database keeps only SHA-256 hashes.
- 2026-10-18 (signup-hardening, P2-S4): the confirmation page sends only `POST /v1/auth/register/preview` when it opens. The preview gives the e-mail of an open token (404 `REGISTRATION_TOKEN_INVALID` otherwise, also when the e-mail has an account). It opens no session and changes nothing. The token is 32 random bytes, so the route cannot find a token by tests. The auth throttle applies to it.
- 2026-10-18 (signup-hardening, requirement 6): one transaction of `prisma.forTenant(newTenantId)` claims the pending row and creates the user, the tenant, the memberships, the data key, and the audit row `auth.register` with `terms:<version>` (the consent of RN04). `TenancyService.createTenantIn(tx, ...)` writes the tenant in the transaction of the caller.
- 2026-10-18 (signup-hardening, P2-S6): a wrong terms version gives 409 `TERMS_VERSION_MISMATCH`, not 400, because the body is valid and the conflict is with the state of the platform. The PWA asks for a reload, because a new deploy carries the new terms text. When `platform_config` has no valid row, the API accepts the version, as the consent of the client link does.
- 2026-10-18 (signup-hardening, P2-S2): the e-mail links carry the token in the fragment (`#token=`). The PWA reads it when the module of the island loads and removes it from the address bar before any request. An old link with `?token=` works for one release (v0.3.0). Remove the query support in v0.4.0. nginx serves the two pages with `Referrer-Policy: no-referrer` and `Cache-Control: no-store`, and writes no access log line for them.
- 2026-10-18 (signup-hardening, item 11): after the token leaves the address bar, it stays in the `sessionStorage` of the tab until a success or a bad token. A reload of the page works. A new tab or a closed tab forgets the token. If the storage does not work, the page works without the reload copy and writes a console warning.
- 2026-10-18 (signup-hardening, P2-S3): `AUTH_MAIL_IP_DAILY_LIMIT` (default 20) counts the sign-ups and the reset requests of one IP address in 24 hours. Over the limit the route answers 202 and does nothing. `AUTH_MAIL_GLOBAL_HOURLY_LIMIT` (default 200) counts the e-mails of the `auth.mail` job in one hour. Over the limit the job sends nothing. A retry after a transient error counts again. The defaults are 100000 when `NODE_ENV=test`. The alert path is the existing one of the API: the metric `personallife.auth.mail_limited` and the log `alert=auth.mail_limit`, with the Grafana alert rules of `infra/fly/README.md`, section 6 (Discord contact point). Limit: the counters are in the memory of each API machine. With N machines the real limits are N times the values, and a restart sets them to zero. Move the counters to PostgreSQL before production runs more than one API machine.
- 2026-10-18 (signup-hardening, P2-S3): nginx takes the client address from `Fly-Client-IP` (realip module). Before, the API saw the address of the Fly proxy, so all the clients shared one per-IP counter (also the auth throttle). Check on staging that the log of the API shows the client addresses.
- 2026-10-18 (signup-hardening, P2-A2): `MAIL_LOG_LINKS=true` writes the e-mail links to the log in production mode. The config accepts it only with `deployment.environment=preview` in `OTEL_RESOURCE_ATTRIBUTES` (`preview.sh` sets it; `fly.api.toml` has `production`, and `deploy.yml` has `staging`).
- 2026-10-18 (signup-hardening, item 16): `preview.sh` makes a new RS256 key pair with `openssl` for each run, and a master key of 32 bytes in base64. The earlier secrets (`JWT_ACCESS_SECRET`, `JWT_LINK_SECRET`, and a 36-byte master key) stopped the preview API at start.
- 2026-10-18 (signup-hardening, P2-S5): the Mailpit image runs `infra/fly/mailpit/require-auth.sh` before Mailpit (Mailpit v1.31 has no option that requires the auth). The container stops when `MP_UI_AUTH` or `MP_SMTP_AUTH` is missing or has a password of less than 16 characters. `MAIL_SMTP_URL` with the SMTP credentials is a Fly secret of each API app. `MP_MAX_AGE=1d` (HITL decision).
- 2026-10-18 (signup-hardening, item 13): the reset claim sets `usedAt` only while the token is open. The same transaction removes the other open tokens of the user. A new reset e-mail removes the older open tokens after a successful send. A password change removes the open tokens.
