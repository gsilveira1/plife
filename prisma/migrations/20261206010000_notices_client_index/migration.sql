-- Notices plan, step 3 (docs/avisos-implementation-plan.md): the LGPD anonymization deletes the notices of
-- one client. This index finds those rows with no full scan of the tenant. Additive migration.
CREATE INDEX "notices_tenantId_clientId_idx" ON "notices"("tenantId", "clientId");
