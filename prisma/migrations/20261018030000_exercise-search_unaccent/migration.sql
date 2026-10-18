-- Patch 2 (architecture v1.4, section 14 item 37): the exercise search ignores accents in `name` and `nameEn`.
--
-- 1. `unaccent` is a trusted extension (PostgreSQL 13 and later). A role with the CREATE privilege on the
--    database can create it without a superuser. `personallife_admin` owns the database in compose and on
--    Fly (infra/compose/db-init/01-roles.sh), and it runs the migrations, so no manual step is necessary.
-- 2. `unaccent(text)` is only STABLE, because it reads the dictionary from the search path. The wrapper
--    names the dictionary with its schema, so the result depends only on the input: it is IMMUTABLE.
--    An IMMUTABLE function can go into an expression index or a generated column later.
--
-- Index decision (2026-10-18): no new index. The search is `f_unaccent(column) ILIKE '%term%'`, a pattern
-- with a leading wildcard, so a B-tree index cannot serve it. EXPLAIN ANALYZE with 6650 rows (650 platform
-- rows, 20 tenants with 300 rows each), as `personallife_app`: the existing index
-- `exercises_tenantId_category_idx` limits the scan to the 950 visible rows (bitmap scan), and the search
-- takes 2 to 10 ms (1 ms without `f_unaccent`). When a tenant has thousands of rows, add a `pg_trgm` GIN
-- index on `public.f_unaccent("name")` and on `public.f_unaccent("nameEn")`. The query needs no change.

CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA public;

CREATE OR REPLACE FUNCTION public.f_unaccent(text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
RETURN public.unaccent('public.unaccent'::regdictionary, $1);

REVOKE ALL ON FUNCTION public.f_unaccent(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.f_unaccent(text) TO personallife_app, personallife_admin;
