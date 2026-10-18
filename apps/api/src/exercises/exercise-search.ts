import type { Prisma } from '../generated/prisma/client';

/**
 * The text search of the exercise lists (section 8.3, R-A2): `q` matches the pt-BR name or the English
 * name (`nameEn`) with a case-insensitive `ILIKE '%q%'`. The trainer list and the admin library list use
 * this filter. No index serves it: the library has about 900 rows for each tenant, so a sequential scan
 * is cheap (see `ExercisesRepository`).
 */
export function exerciseSearchWhere(q: string): Prisma.ExerciseWhereInput {
  return {
    OR: [
      { name: { contains: q, mode: 'insensitive' } },
      { nameEn: { contains: q, mode: 'insensitive' } },
    ],
  };
}
