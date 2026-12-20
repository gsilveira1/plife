# Bug Triage: Missing `paymentStatus` Column in `clients` Table

## Defect Summary

- **Error**: `500 INTERNAL` on `GET /v1/clients?limit=20`
- **Prisma Error**:
  ```
  Invalid `prisma.client.findMany()` invocation:
  The column `clients.paymentStatus` does not exist in the current database.
  ```
- **Trace ID**: `0806fc80a139bc03bc2511938e58d51e`

## Root Cause Analysis

1. In migration `20261102000000_client_payment_status`, the column `paymentStatus` was added to `schema.prisma`:
   ```prisma
   enum ClientPaymentStatus {
     CURRENT
     OVERDUE
   }
   paymentStatus ClientPaymentStatus @default(CURRENT)
   ```
2. The Prisma client was generated with this field (`pnpm db:generate`), but the migration SQL had not yet been deployed to the live/development PostgreSQL database via `pnpm db:migrate` (`prisma migrate deploy`).
3. Whenever `ClientsService.listClients` executed `prisma.forTenant(...).client.findMany(...)`, Prisma included `paymentStatus` in the `SELECT` clause, resulting in PostgreSQL error `42703 (undefined_column)`.

## Affected Files

- `prisma/migrations/20261102000000_client_payment_status/migration.sql`
- `prisma/schema.prisma`
- Database schema on PostgreSQL (missing `ClientPaymentStatus` enum and `clients.paymentStatus` column)

## Fix Applied

1. Executed `pnpm db:migrate` (`prisma migrate deploy --config ../../prisma/prisma.config.ts`).
2. Confirmed database status: `Database schema is up to date!`.
3. Verified `db:migrate:status` reports all 13 migrations applied.
