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
3. Start Postgres, PgBouncer, the OTel Collector and Mailpit: `infra/scripts/dev.sh up`.
4. Create the environment of the API from the comments at the end of `infra/compose/.env.example` (`apps/api/.env`).
5. Run the migrations: `infra/scripts/dev.sh migrate`.
6. Run the seed: `infra/scripts/dev.sh seed`.
7. Start the API: `pnpm --filter @personallife/api dev` (port 3000).
8. Start the web: `pnpm --filter @personallife/web dev` (port 4321, `PUBLIC_API_URL=http://localhost:3000`).

Other commands: `infra/scripts/dev.sh logs`, `infra/scripts/dev.sh psql`, `infra/scripts/dev.sh down` (add `-v` to remove the data). Set other ports in `infra/compose/.env` when two checkouts run at the same time.

## Quality gate

```
pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm test:int && pnpm test:bdd
```

- `pnpm test:bdd` needs a running API (`API_URL`). Without it, the suite prints a skip message.
- `pnpm test:e2e` needs a deployed web app (`E2E_BASE_URL`). `pnpm test:load` needs `API_URL` and Docker.
- CI runs the same gate in this order: static, unit, integration and BDD, build with the OpenAPI diff, Docker images, preview with the E2E smoke (`.github/workflows/ci.yml`).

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

- The default exercise library comes from a CC0 (public domain) exercise database. The import script in `prisma/` maps it to the taxonomy of `@personallife/contracts`.
- The default anamnesis template follows the structure of the PAR-Q+ (Physical Activity Readiness Questionnaire for Everyone). The PAR-Q+ is a copyright of the PAR-Q+ Collaboration; the text in the product is an adaptation, not a copy of the questionnaire.
- Product code: private, all rights reserved.
