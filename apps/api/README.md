# @personallife/api

NestJS 11 modular monolith of PersonalLife (architecture section 7). This package delivers the foundation of wave 1:
`common`, `telemetry`, `tenancy`, `auth`, `authz`, `users`, `audit`, and the core of `magic-links`.

## Start

1. Start PostgreSQL 16 (for example `docker run -e POSTGRES_PASSWORD=postgres -p 5432:5432 postgres:16-alpine`).
2. Copy `apps/api/.env.example` to `apps/api/.env`. Run `pnpm --filter @personallife/api gen:keys >> apps/api/.env`.
3. Run the migrations: `pnpm db:migrate` (uses `DATABASE_URL_MIGRATE`).
4. Create the API role: `CREATE ROLE pl_api LOGIN PASSWORD '...' IN ROLE personallife_app;`. Put it in `DATABASE_URL`.
5. Run the seeds: `pnpm db:seed` (roles, config, template, first admin, exercise library) and `pnpm --filter @personallife/api db:seed:dev` (demo tenant).
6. Start the API: `pnpm --filter @personallife/api dev`. Swagger: `http://localhost:3000/docs` (not in production).

## Scripts

| Script                                                                         | Purpose                                                                                                                                               |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dev`, `build`, `start`                                                        | `nest start --watch`, `nest build` (tsc, CommonJS), `node dist/main.js`                                                                               |
| `dev:worker`, `start:worker`                                                   | The media worker: `nest start --watch --entryFile worker`, `node dist/worker.js` (see "Media worker")                                                 |
| `lint`, `typecheck`                                                            | ESLint flat config of `@personallife/config`; `tsc --noEmit`                                                                                          |
| `test`                                                                         | Unit tests (Vitest with SWC for the decorators)                                                                                                       |
| `test:int`                                                                     | Integration tests (Vitest, Supertest, Testcontainers). Needs Docker.                                                                                  |
| `db:migrate`, `db:migrate:status`                                              | `prisma migrate deploy` / `status` with the root config (`prisma` is a runtime dependency, for the release command of the image)                      |
| `db:jobs:install`, `db:release`                                                | Installs or migrates the pg-boss schema from `dist` (migration role); `db:release` runs `db:migrate` and then `db:jobs:install`                       |
| `jobs:run <type> [window]`                                                     | Sends the primary job of a scheduled job by hand (see the root README, "Operations: scheduled jobs")                                                  |
| `db:generate`, `db:migrate:dev`, `db:seed`, `db:seed:exercises`, `db:seed:dev` | Delegate to the `@personallife/prisma` workspace package (needs pnpm)                                                                                 |
| `media:import-repdb`                                                           | Image import of the RepDB library from `dist` (section 15.2.1). Run it after the text import. Exit code 2: an exercise failed; 3: the license changed |
| `openapi`                                                                      | Builds and writes `apps/api/openapi.json` (the CI diffs it)                                                                                           |
| `gen:keys`                                                                     | Prints an RS256 key pair and a master key for `.env`                                                                                                  |

## Module layout and build

- The app compiles to CommonJS with `module: NodeNext`. The workspace packages (`@personallife/contracts`, `@personallife/authz`) are ESM; Node 24 loads them with `require(esm)`. No bundler and no `.js` suffixes in the sources.
- The Prisma client is generated into `src/generated/prisma` (`prisma-client` generator, `moduleFormat = "cjs"`, extensionless imports). Run `pnpm db:generate` after a schema change.
- Vitest compiles the decorators with `unplugin-swc`. Scripts that boot Nest must run from `dist` (`tsx` does not emit decorator metadata); the OpenAPI export is in `src/scripts`.
- `prisma/` is a small workspace package (`@personallife/prisma`) that owns the CLI, the migrations, and the seeds. It is tooling, not a library: the API imports only the generated client. The seeds use their own generated copy (`prisma/generated`, gitignored; `pnpm db:generate` writes both).

## Request pipeline

1. Express middlewares (`bootstrap.ts`): request id, link headers (`Cache-Control: no-store`, `Referrer-Policy: no-referrer` on `/v1/link/*`), helmet, CORS allow-list, cookies, JSON only (415), body limit 100 kb (1 MB for `POST /v1/link/anamnesis`).
2. `TenantContext` middleware opens an `AsyncLocalStorage` store for the request.
3. Guards: `ThrottlerGuard`, then `PermissionsGuard` (default deny). A route must carry one of `@Public()`, `@Authenticated()`, `@RequirePermission(p)`, or `@RequireLinkScope(s)`. The integration test `authz-matrix` lists every route and fails when one has no decorator.
4. `ZodValidationPipe` (`nestjs-zod`) validates the DTOs created from the contracts.
5. Interceptors: telemetry attributes (`tenant.id`, `user.role`, `link.type`), idempotency (`Idempotency-Key`), audit (`@Audited(action)`).
6. `ProblemDetailsFilter` maps every error to RFC 9457 with a `code`, a `traceId`, and no stack trace.

## Tenancy and RLS

- `PrismaService.base` is the API connection without a tenant context. Use it only for platform and identity tables (users, tenants, refresh tokens, platform config). A tenant table read through `base` returns zero rows.
- `PrismaService.forTenant(id)` runs every operation in a transaction that first executes `SELECT set_config('app.tenant_id', $1, true)`. A query extension fills `tenantId` on create and adds `where.tenantId` on reads, updates, and deletes. For `$transaction(fn)` the context is set once.
- Models with a nullable `tenantId` (`Role`, `Membership`, `Exercise`, `AnamnesisTemplate`, `AuditLog`, `IdempotencyKey`) read platform rows (`tenantId IS NULL`) and the own rows; writes are strict. This mirrors the RLS policies of `prisma/migrations/20261017000100_security`.
- `PrismaService.forUser(id)` sets `app.user_id`, so the identity flows read the memberships of one user without a tenant.
- `PrismaService.forPlatform()` is the admin connection (`DATABASE_URL_ADMIN`, BYPASSRLS). Only the `admin` module may use it.
- `POST /v1/link/unlock` knows no tenant before the lookup. It calls the SQL function `resolve_magic_link(hash)` (SECURITY DEFINER, owned by `personallife_admin`), which returns only the link id and the tenant id.

## Authentication

- Access token: RS256 JWT, 15 minutes, claims from `AccessTokenClaims` (contracts). Refresh token: opaque, rotated on each use, SHA-256 in the database, cookie `pl_refresh` (`httpOnly; Secure; SameSite=Lax; Path=/v1/auth`). Reuse of a rotated token revokes the whole family.
- Login lockout: 10 failures lock the account for 15 minutes (429 `ACCOUNT_LOCKED`, `Retry-After`). The attempt is reserved with one atomic SQL update before the password check.
- MFA (TOTP): optional for trainers. A platform user without MFA gets `403 MFA_REQUIRED` with an `mfaToken` member; that token opens only `POST /v1/auth/mfa/setup` and `POST /v1/auth/mfa/enable`. `mfa/enable` returns a full session.
- A platform user reaches a tenant route only with an `impersonation` claim backed by an `admin.tenant.access` audit row (the `admin` module of wave 2 issues it).
- Password reset: `POST /v1/auth/password/forgot` (alias `POST /v1/auth/password-reset`) always answers 202. `POST /v1/auth/password/reset` (alias `POST /v1/auth/password-reset/confirm`) sets the new password. The `MailPort` logging transport never logs the address. The reset revokes every refresh token of the user.

## Magic links

- `POST /v1/clients/:id/link` revokes the previous CLIENT link and creates a new one (32 random bytes, base64url; the database keeps the SHA-256). The URL `${PUBLIC_WEB_URL}/l/<token>` is returned once.
- `POST /v1/link/unlock` checks the token hash and the PIN (argon2id). A wrong PIN answers 401 `PIN_INVALID` with `remainingAttempts`. Five wrong PINs lock the client for 15 minutes (429 `PIN_LOCKED`, audit row `link.pin_locked`, counter `personallife.pin.locks`). The PIN check runs even for an unknown token.
- The link session is a 30-day JWT (`LinkSessionClaims`). `MagicLinkGuard` reloads the link on every request: revoked, expired, wrong version, or inactive client ends the session. Before the consent (RN20) only `POST /v1/link/consent` is allowed (403 `CONSENT_REQUIRED`).
- `GET /v1/link/manifest.webmanifest` needs the link session and the header `X-Link-Token` with the plain URL token. The PWA fetches it with `fetch()` and installs it through a blob URL. The API checks that the token belongs to the session.
- `PUT /v1/clients/:id/pin` sets the PIN, resets the counters, and bumps the version of the valid links (open sessions end).
- Wave 2: `MagicLinksService.createAnamnesisLink(tx, input)` creates the ANAMNESIS link inside the caller transaction.

## Consent model

The `Consent` table keeps one row for each acceptance (`termsVersion`, `healthDataConsent`, `acceptedAt`, `ipHash`, `linkId`). `Client.consentAt` and `Client.consentTermsVersion` cache the latest row. The consent is current when `consentTermsVersion` equals `termsVersion` of the platform config; a new terms version asks the client again.

## Tests

- Unit (`src/**/*.spec.ts`): the lock rules, the refresh rotation verdicts, the policies, the idempotency hash, the tenant argument rewrite (checked against `schema.prisma`).
- Integration (`test/int/*.int.spec.ts`): one PostgreSQL container for the run (random port); the global setup generates the clients, migrates, and seeds a template database; each file clones it. Covered: RLS on every table with `tenantId` (list read from the generated client), the role x route matrix (routes listed from the Nest container), the auth flows, the magic links, and the rate limit.

## Media worker (patch 1, section 15.3)

The worker processes the exercise media: `node dist/worker.js` (Fly process group `worker`, same image as the API).
It boots a Nest application context with no HTTP server (`WorkerAppModule`) and runs these pg-boss queues:

| Queue                 | Work                                                                                                                                                                                                                                                             |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `media.process`       | One item (`{ mediaId, tenantId }`). Atomic claim (PENDING to PROCESSING), content check, sharp (images) or ffmpeg (video, animated GIF), public variants, READY or FAILED.                                                                                       |
| `media.sweep-pending` | Every 15 minutes (window `YYYYMMDDTHHMM`). Sends `media.process` again for PENDING items older than `MEDIA_PENDING_SWEEP_AFTER_MINUTES` (20) and for stale PROCESSING items. Fails a PENDING item with no upload (R-A3). Reports the items stuck for 15 minutes. |
| `media.purge-raw`     | Daily. Deletes the raw originals `MEDIA_RAW_RETENTION_DAYS` after the processing and clears `rawKey`.                                                                                                                                                            |
| `media.purge-deleted` | Daily. For items soft-deleted `MEDIA_DELETED_RETENTION_DAYS` ago: deletes the public objects when no other item needs the same `sha256`, then deletes the raw original and the row.                                                                              |

Rules:

- **Media off (patch 2).** With `MEDIA_ENABLED=false` (preview apps) the worker starts no job and logs one info line; the process stays up. The API creates no S3 client and logs one warning at start. The media controllers (`@MediaFeature()`: uploads, local storage, exercise media of the tenant and of the admin library, `GET /v1/tenant/storage`) answer 503 `MEDIA_DISABLED`, and the sheets give `media: []`.
- **Maximum PENDING time.** The signed URL is valid for `MEDIA_SIGNED_URL_TTL_SECONDS` (15 min). After it and 5 minutes of grace, the sweep marks a PENDING item with no upload FAILED (`UPLOAD_MISSING`) and sends an uploaded item with no confirm to `media.process`. With the 15-minute cron, a PENDING item leaves PENDING 20 to 35 minutes after its creation. The configuration refuses `MEDIA_PENDING_SWEEP_AFTER_MINUTES` shorter than the signed URL time plus 5 minutes.
- **Roles.** `JOBS_ROLE=api` runs the scheduled tenant jobs only. `worker` runs the media jobs only. `all` (default) runs both in one process: then `app.module.ts` must import `MediaWorkerModule`. `dist/worker.js` always uses `worker`.
- **ffmpeg.** `FFMPEG_PATH`, else the dev dependency `ffmpeg-static` outside production, else `ffmpeg` on the PATH. The worker checks the binary at start (libx264, HEVC, H.264, and GIF decoders). A transient start error (a lost connection) gives new starts with a backoff (`JOBS_START_RETRY_LIMIT`, `JOBS_START_RETRY_DELAY_SECONDS`). In the worker process a permanent start problem (no ffmpeg, no `DATABASE_URL_ADMIN`, no pg-boss schema), or the end of the new starts, stops the process with exit code 1. In the API process (`all`) the API continues without the media jobs (error log and `personallife.media.worker.runtime_errors`).
- **Content check.** The worker reads the real type from the first bytes. The declared type (the extension of the raw key) must agree (MP4 and QuickTime are one family). A mismatch is `UNSUPPORTED_TYPE`.
- **Images.** Auto-rotate, all metadata removed (EXIF GPS), WebP 320 px (thumb) and 960 px (full) on the longest side, never enlarged. RepDB platform items (`source = repdb-free`): only the thumb; the 512 px original is the full image (copied when it is a clean WebP). A still GIF is an image; an animated GIF becomes a VIDEO (MP4 + poster).
- **Video.** MP4 H.264, 1280x720 at most, 1.5 Mbit/s, 30 fps at most, no audio, `+faststart`, yuv420p, and a WebP poster of the first frame. More than 60 s is `TOO_LONG`. The input uses a forced demuxer and only the `file` protocol.
- **Limits.** Each ffmpeg and sharp step has `MEDIA_PROCESS_TIMEOUT_SECONDS`. Each ffmpeg process has `MEDIA_FFMPEG_MEMORY_MB` of virtual memory (`ulimit -v`) and 2 threads. sharp refuses more than 64 megapixels (`TOO_LARGE`). Each job uses its own temporary directory, removed in `finally`.
- **Storage.** Variants go to the public bucket as `ex/<sha256 of the original>/<variant>.<ext>` with the immutable cache header. A key that exists is not written again. `bytes` is the sum of the stored variants.
- **Connections.** A tenant item uses the tenant client (RLS). A platform item, the sweep selection, and the `sha256` rule use the admin connection through `PlatformPrisma` (`DATABASE_URL_ADMIN` is required).
- **Retries.** Only transient errors retry (database errors of `job-errors.ts`, and storage time-outs, throttling, and 5xx), with `JOBS_RETRY_LIMIT`. Before a retry the item goes back to PENDING. A bad file is a permanent FAILED and the job completes. An unexpected error, or the last retry, gives FAILED (`PROCESSING_ERROR`) and the dead-letter queue `media.process.dlq`.
- **Queue.** `media.process` has the policy `exclusive` with the singleton key `media.process:<mediaId>`: one live job for each item. `ensureMediaProcessQueues` creates it (the deploy step, the API sender, and the worker). The worker then updates its retry options.
- **Telemetry.** Span `media.process` (`media.kind`, `media.owner`, `media.outcome`). Metrics: `personallife.media.processed`, `personallife.media.failed` (`media.fail_reason`), `personallife.media.time_to_ready`, `personallife.media.process.duration`, `personallife.media.stored_bytes` (`tenant.id`), `personallife.media.stuck_items` (gauge, alert when it is more than 0), `personallife.media.purge_failures`. The pending sweep also writes the log `alert=media.stuck`.
- **Shutdown.** SIGTERM drains the active jobs for `JOBS_SHUTDOWN_TIMEOUT_SECONDS`. A job that does not end in time stays PROCESSING; pg-boss expires it after 15 minutes and retries it, or the pending sweep sends it again.

## Error codes

`ErrorCode` from contracts plus `ACCOUNT_LOCKED` (login lockout, 429). `PIN_LOCKED` is 429 with `Retry-After`. `LINK_REVOKED` and `LINK_EXPIRED` are 410.
