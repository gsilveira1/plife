# PersonalLife

PersonalLife is a multi-tenant CRM for personal trainers. A trainer manages clients, anamnesis forms, physical assessments and workout sheets. Each client opens a magic link with a PIN on the phone, sees the workout of the day, logs the sets (also offline) and installs the page on the home screen.

- Architecture (pt-BR, approved v1.0): [`docs/arquitetura-crm-personal.md`](docs/arquitetura-crm-personal.md)
- Implementation plan and conventions: [`docs/implementation-plan.md`](docs/implementation-plan.md)
- Cloud and operations: [`infra/fly/README.md`](infra/fly/README.md)
- Agent instructions: `AGENTS.md`

## Stack

Node 24, pnpm 10, Turborepo 2, TypeScript 5.9. API: NestJS 11, Prisma 7, PostgreSQL 16 with Row Level Security. Web: Astro 7, React 19 islands, Zustand, Tailwind 4, PWA. Telemetry: OpenTelemetry with the Collector. Tests: Vitest, Testcontainers, Cucumber.js, Playwright, k6, Schemathesis. Cloud: Fly.io (region `gru`), Docker.

## Prerequisites

- Node 24 (`.nvmrc`) and pnpm 10 (`corepack enable`).
- Docker with Docker Compose v2.
- Optional: `flyctl` for deploys.

## Start locally

1. Install the dependencies: `pnpm install`.
2. Create the local environment file: `cp infra/compose/.env.example infra/compose/.env`. Change the passwords.
3. Create the environment of the API:
   - `cp apps/api/.env.example apps/api/.env`, then `pnpm --filter @personallife/api gen:keys >> apps/api/.env`.
   - Set the database URLs from the comments at the end of `infra/compose/.env.example`.
   - Set `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` (10 characters or more). The seed stops without them.
   - The API, its scripts, and the seeds read this file (never in production). Exported variables win.
4. Start the stack: `infra/scripts/dev.sh up`. The script uses `infra/compose/docker-compose.dev.yml`. It builds the API image, runs the migrations, and starts the API (port 3000).
5. Run the seed: `infra/scripts/dev.sh seed`.
6. Start the web: `pnpm --filter @personallife/web dev` (port 4321, `PUBLIC_API_URL=http://localhost:3000`).
7. Read the e-mails of the system in Mailpit: `http://localhost:8025`. Mailpit keeps all the e-mails. It does not send them to a real inbox.

The API container has no hot reload. To edit the API with hot reload:

1. Stop the container: `docker compose -f infra/compose/docker-compose.dev.yml stop api`.
2. Start the API: `pnpm --filter @personallife/api dev` (port 3000).
3. After you add a migration, run `infra/scripts/dev.sh migrate`.

Other commands: `infra/scripts/dev.sh logs`, `infra/scripts/dev.sh psql`, `infra/scripts/dev.sh down` (add `-v` to remove the data). Set other ports in `infra/compose/.env` when two checkouts run at the same time.

## Quality gate

```
pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm test:int && pnpm test:bdd
```

- `pnpm test:bdd` needs a running API (`API_URL`). Without it, the suite prints a skip message.
- `pnpm test:e2e` needs a deployed web app (`E2E_BASE_URL`). `pnpm test:load` needs `API_URL` and Docker.
- CI runs the same gate in this order: static, unit, integration and BDD, build with the OpenAPI diff, Docker images, preview with the E2E smoke (`.github/workflows/ci.yml`).

## Operations: scheduled jobs

The API process runs the scheduled jobs with pg-boss (schema `pgboss`). Each schedule sends a primary job. The primary job sends one child job for each tenant.

| Job                 | Default schedule (UTC)  | Work of each child job                                                              |
| ------------------- | ----------------------- | ----------------------------------------------------------------------------------- |
| `anamnesis.expire`  | `5 * * * *` (each hour) | Marks the pending anamneses after `expiresAt` as `EXPIRED` and revokes their links. |
| `clients.anonymize` | `30 3 * * *` (each day) | Anonymizes the clients deleted more than `CLIENT_RETENTION_DAYS` days ago (LGPD).   |
| `idempotency.purge` | `15 4 * * *` (each day) | Deletes the expired `idempotency_keys` rows. One more child job for the platform.   |

- Configuration: the `JOBS_*` variables in `apps/api/.env.example`. `JOBS_ENABLED=false` stops the runner. The default is `false` only when `NODE_ENV=test`.
- Install: the deploy step `pnpm --filter @personallife/api db:release` runs the migrations and then `db:jobs:install`, with `DATABASE_URL_MIGRATE`. Locally, `infra/scripts/dev.sh migrate` does the two steps.
- Each tenant runs one time in each window (the UTC hour for `anamnesis.expire`, the UTC day for the other jobs). A second run in the same window skips the tenants that already ran.
- Retries: only transient database errors, `JOBS_RETRY_LIMIT` times. Then the job goes to the queue `<type>.dlq`. Watch the metrics `personallife.jobs.runs` (`job.outcome=deadletter`) and `personallife.jobs.runtime_errors`.
- Start: if pg-boss cannot start because of a transient error (a lost connection), the runner starts again with a backoff, `JOBS_START_RETRY_LIMIT` times, and then every 5 minutes until it runs. At the limit, or after a permanent error (the runner then stays `failed`), the metric `personallife.jobs.start_exhausted` gives the alert. `/health/ready` reports the runner state as `degraded` and stays 200, because the API routes work without the jobs. The media worker stops its starts at the limit and exits with code 1, so Fly restarts it. `/health/live` does not check the runner.
- Shutdown: on `SIGTERM` the runner waits `JOBS_SHUTDOWN_TIMEOUT_SECONDS` for the active jobs before Prisma disconnects.

To trigger a job by hand, build the API and send the primary job. A running API worker does the work.

1. Run `pnpm --filter "@personallife/api..." build`.
2. Run `pnpm --filter @personallife/api jobs:run anamnesis.expire` with `DATABASE_URL` of the API. On Fly, run `flyctl ssh console --app personallife-api -C "pnpm jobs:run anamnesis.expire"`.
3. To run again in a window that already ran, give a new window label: `pnpm --filter @personallife/api jobs:run clients.anonymize manual-1`.
4. Read the result in the API log (`job completed`, with the counts) or in `pgboss.job` (`state`, `output`).

The command prints `jobId: null` when a primary job of the same type is already queued or active.

## Layout of the monorepo

| Path                   | Content                                                                           |
| ---------------------- | --------------------------------------------------------------------------------- |
| `apps/api`             | NestJS modular monolith (`@personallife/api`)                                     |
| `apps/web`             | Astro PWA with the islands `/app`, `/admin` and `/l/:token` (`@personallife/web`) |
| `packages/contracts`   | Zod schemas and DTO types (single source for the API and the web)                 |
| `packages/authz`       | Permission catalogue, system roles and link scopes                                |
| `packages/assessments` | Pure calculation functions of the assessments                                     |
| `packages/telemetry`   | OpenTelemetry setup for node and browser, attribute scrubber                      |
| `packages/api-client`  | Typed HTTP client generated from the OpenAPI document                             |
| `packages/config`      | Shared tsconfig and ESLint configuration                                          |
| `prisma/`              | Schema, SQL migrations with RLS, seeds                                            |
| `tests/behavior`       | Gherkin features in pt-BR against the API (Cucumber.js)                           |
| `tests/e2e`            | Playwright (mobile Chromium, mobile WebKit, desktop)                              |
| `tests/load`           | k6 scenarios through the `grafana/k6` image                                       |
| `tests/exploratory`    | Charters, session reports and API fuzzing                                         |
| `infra/compose`        | Local Docker Compose stack                                                        |
| `infra/docker`         | Dockerfiles of the API and the web, nginx template                                |
| `infra/otel`           | OTel Collector configuration                                                      |
| `infra/fly`            | Fly.io configs, database image with WAL-G, runbooks                               |
| `.github`              | CI workflows and composite actions                                                |

## Licence credits

- The default exercise library and its images come from the free tier of RepDB (https://repdb.co, "RepDB Free Tier License v1.0", copy in `prisma/seeds/licenses/repdb-free-v1.0.md`). The license requires the visible credit "Exercise data by RepDB (repdb.co)" and forbids the redistribution of the data or of the pt-BR translation as a dataset. Two idempotent steps import it:
  1. Text: `pnpm db:seed` (or `pnpm --filter @personallife/api db:seed:exercises`). It reads `exercises.json` of the pinned commit, merges the pt-BR overlay `prisma/seeds/data/repdb-ptbr.json`, and maps the fields to the taxonomy of `@personallife/contracts`. `pnpm --filter @personallife/prisma seed:exercises:check` maps the full file without a database.
  2. Images: `pnpm --filter @personallife/api build && pnpm --filter @personallife/api media:import-repdb`. It checks the license hash, puts the originals into the raw bucket, creates the platform media rows, and sends `media.process` to the media worker.
- The default anamnesis template follows the structure of the PAR-Q+ (Physical Activity Readiness Questionnaire for Everyone). The PAR-Q+ is a copyright of the PAR-Q+ Collaboration; the text in the product is an adaptation, not a copy of the questionnaire.
- Product code: private, all rights reserved.
