-- Review finding A8: indexes for foreign keys and hot read paths. Additive only.

-- The RESTRICT foreign key "training_sessions_workoutId_fkey": a delete of a workout (sheet edit) checks this column.
CREATE INDEX "training_sessions_workoutId_idx" ON "training_sessions"("workoutId");

-- Links of one anamnesis (revoke on submit and on expiry). The column has no foreign key.
CREATE INDEX "magic_links_tenantId_anamnesisId_idx" ON "magic_links"("tenantId", "anamnesisId");

-- Lookups of the workout items by exercise inside one tenant.
CREATE INDEX "workout_exercises_tenantId_exerciseId_idx" ON "workout_exercises"("tenantId", "exerciseId");

-- Keyset order of the client list: ORDER BY "name", "id" inside one tenant.
CREATE INDEX "clients_tenantId_name_id_idx" ON "clients"("tenantId", "name", "id");
