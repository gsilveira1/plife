# Behavior tests (BDD)

Gherkin features in pt-BR (`# language: pt`) that run against a live API with Cucumber.js.

- Features: `features/<group>/*.feature`, one group for each group of business rules.
- Steps and support: `src/steps`, `src/support` (TypeScript through `tsx`).
- The harness starts nothing. It expects `API_URL` (for example `http://127.0.0.1:3000`).
- The default profile skips scenarios with `@wip`. Run them with `pnpm test:wip`.

## Run

```
API_URL=http://127.0.0.1:3000 pnpm test:bdd
```

Without `API_URL` the suite prints a skip message and exits with 0.

## Trainer account

`loginAsTrainer()` logs in with `BDD_TRAINER_EMAIL` and `BDD_TRAINER_PASSWORD` (defaults in `src/support/world.ts`). When the login answers 401, it registers the trainer with `POST /v1/auth/register` and logs in again.

## In CI

The job `integration` of `.github/workflows/ci.yml` uses the action `.github/actions/start-api`: it starts Postgres in Docker, runs the migrations and the seed, starts the API in the background, waits for `/health/live`, and then runs `pnpm test:bdd`.
