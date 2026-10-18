import { describe, expect, it } from 'vitest';
import { exerciseSearchWhere } from './exercise-search';

describe('exerciseSearchWhere (R-A2)', () => {
  it('matches the pt-BR name or the English name, case-insensitive', () => {
    expect(exerciseSearchWhere('bench')).toEqual({
      OR: [
        { name: { contains: 'bench', mode: 'insensitive' } },
        { nameEn: { contains: 'bench', mode: 'insensitive' } },
      ],
    });
  });
});
