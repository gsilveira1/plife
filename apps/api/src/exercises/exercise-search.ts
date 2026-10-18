import type { Prisma, PrismaClient } from '../generated/prisma/client';

/** The raw query port of the search: a tenant client, a tenant transaction, or the platform client. */
export type ExerciseSearchDb = Pick<PrismaClient, '$queryRaw'>;

/**
 * The rows that the search can see. `tenantId: null` = the platform library only (admin console).
 * A tenant id = the platform library plus the rows of that tenant (the RLS policy also applies).
 */
export interface ExerciseSearchScope {
  tenantId: string | null;
}

/**
 * Makes the `ILIKE` pattern of the search text: `%text%`, with `\`, `%`, and `_` escaped. Thus, the text
 * matches as a literal and a `%` from the user is not a wildcard. `\` is the default escape of `ILIKE`.
 */
export function exerciseSearchPattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}

/**
 * The text search of the exercise lists (section 8.3, R-A2, patch 2 item 37). `q` matches the pt-BR name or
 * the English name (`nameEn`), without case (`ILIKE`) and without accents (`public.f_unaccent`, migration
 * `20261018030000_exercise-search_unaccent`): "flexao" finds "Flexão", "supíno" finds "Supino".
 *
 * Prisma cannot call a SQL function in a `where`, so a parameterized raw query selects the ids and the
 * caller adds `{ id: { in: ids } }` to the Prisma query. The filters, the order, and the keyset page stay
 * in Prisma. The search text is always a bind parameter, never a part of the SQL text.
 *
 * No new index (a leading wildcard): the `tenantId` index limits the scan to the visible rows, about 650
 * platform rows plus the tenant rows. The migration records the `EXPLAIN` decision.
 */
export async function exerciseSearchWhere(
  db: ExerciseSearchDb,
  q: string,
  scope: ExerciseSearchScope,
): Promise<Prisma.ExerciseWhereInput> {
  const pattern = exerciseSearchPattern(q);
  const rows =
    scope.tenantId === null
      ? await db.$queryRaw<{ id: string }[]>`
          SELECT "id" FROM "exercises"
          WHERE "tenantId" IS NULL
            AND (public.f_unaccent("name") ILIKE public.f_unaccent(${pattern})
              OR public.f_unaccent("nameEn") ILIKE public.f_unaccent(${pattern}))`
      : await db.$queryRaw<{ id: string }[]>`
          SELECT "id" FROM "exercises"
          WHERE ("tenantId" IS NULL OR "tenantId" = ${scope.tenantId}::uuid)
            AND (public.f_unaccent("name") ILIKE public.f_unaccent(${pattern})
              OR public.f_unaccent("nameEn") ILIKE public.f_unaccent(${pattern}))`;
  return { id: { in: rows.map((row) => row.id) } };
}
