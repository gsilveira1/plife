import { describe, expect, it, vi } from 'vitest';
import { exerciseSearchPattern, exerciseSearchWhere } from './exercise-search';
import type { ExerciseSearchDb } from './exercise-search';

const TENANT = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f61';

function fakeDb(ids: string[]) {
  const queryRaw = vi.fn((strings: TemplateStringsArray, ...values: unknown[]) => {
    void strings;
    void values;
    return Promise.resolve(ids.map((id) => ({ id })));
  });
  return { db: { $queryRaw: queryRaw } as unknown as ExerciseSearchDb, queryRaw };
}

function sqlOf(call: unknown[]): string {
  return (call[0] as TemplateStringsArray).join('?');
}

describe('exerciseSearchPattern', () => {
  it('wraps the text in wildcards', () => {
    expect(exerciseSearchPattern('supino')).toBe('%supino%');
  });

  it('escapes the LIKE characters, so the text of the user matches as a literal', () => {
    expect(exerciseSearchPattern('50%_a\\b')).toBe('%50\\%\\_a\\\\b%');
  });
});

describe('exerciseSearchWhere (R-A2, patch 2 item 37)', () => {
  it('matches name and nameEn without accents and without case, with bind parameters only', async () => {
    const { db, queryRaw } = fakeDb(['a', 'b']);
    const where = await exerciseSearchWhere(db, "flexao'; DROP TABLE exercises; --", {
      tenantId: TENANT,
    });
    expect(where).toEqual({ id: { in: ['a', 'b'] } });
    const call = queryRaw.mock.calls[0]!;
    const sql = sqlOf(call);
    expect(sql).toContain('public.f_unaccent("name") ILIKE public.f_unaccent(?)');
    expect(sql).toContain('public.f_unaccent("nameEn") ILIKE public.f_unaccent(?)');
    expect(sql).toContain('"tenantId" IS NULL OR "tenantId" = ?::uuid');
    // The search text is never part of the SQL text.
    expect(sql).not.toContain('DROP');
    expect(call.slice(1)).toEqual([
      TENANT,
      "%flexao'; DROP TABLE exercises; --%",
      "%flexao'; DROP TABLE exercises; --%",
    ]);
  });

  it('reads only the platform rows when the scope has no tenant (admin library)', async () => {
    const { db, queryRaw } = fakeDb([]);
    const where = await exerciseSearchWhere(db, 'Supíno', { tenantId: null });
    expect(where).toEqual({ id: { in: [] } });
    const call = queryRaw.mock.calls[0]!;
    expect(sqlOf(call)).toContain('WHERE "tenantId" IS NULL\n');
    expect(call.slice(1)).toEqual(['%Supíno%', '%Supíno%']);
  });
});
