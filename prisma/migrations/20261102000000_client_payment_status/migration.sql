-- BotCenter/WhatsApp refactor: payment standing of a client (set by the tenant).
-- OVERDUE clients never receive WhatsApp messages (tenant sends or the BotCenter bot).
-- Additive and backwards compatible: existing rows default to CURRENT. No RLS change: the existing
-- `clients` tenant-isolation policy already covers every column.
CREATE TYPE "ClientPaymentStatus" AS ENUM ('CURRENT', 'OVERDUE');

ALTER TABLE "clients" ADD COLUMN "paymentStatus" "ClientPaymentStatus" NOT NULL DEFAULT 'CURRENT';
