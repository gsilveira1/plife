import { SaveExerciseRequest } from '@personallife/contracts';
import { describe, expect, it, vi } from 'vitest';
import type { TenantTx } from '../tenancy/prisma.service';
import { ExercisesRepository } from './exercises.repository';

const ID = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f72';

function fakeDb() {
  const update = vi.fn(async (args: unknown) => args);
  const create = vi.fn(async (args: unknown) => args);
  const db = { exercise: { update, create } } as unknown as TenantTx;
  return { db, update, create };
}

const dataOf = (call: ReturnType<typeof vi.fn>) =>
  (call.mock.calls[0]?.[0] as { data: Record<string, unknown> }).data;

describe('ExercisesRepository.update (SaveExerciseRequest: an absent field keeps the stored value)', () => {
  it('does not write active when the request does not send it', async () => {
    const { db, update } = fakeDb();
    await new ExercisesRepository().update(db, ID, SaveExerciseRequest.parse({ name: 'Remada' }));
    expect(dataOf(update)).not.toHaveProperty('active');
  });

  it('writes active when the request sends it', async () => {
    const { db, update } = fakeDb();
    const input = SaveExerciseRequest.parse({ name: 'Remada', active: false });
    await new ExercisesRepository().update(db, ID, input);
    expect(dataOf(update)).toMatchObject({ active: false });
  });

  it('creates an active row when the request does not send active', async () => {
    const { db, create } = fakeDb();
    await new ExercisesRepository().create(db, SaveExerciseRequest.parse({ name: 'Remada' }));
    expect(dataOf(create)).toMatchObject({ active: true });
  });
});
