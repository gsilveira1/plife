-- Patch 1 (architecture v1.3, section 8.3): the description of the exercise. The RepDB import writes the
-- pt-BR translation (the English text is the fallback). Additive: a nullable column without a default.
-- RLS and the grants of "exercises" apply to the new column with no change.
ALTER TABLE "exercises" ADD COLUMN "description" TEXT;
