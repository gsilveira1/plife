import type { WorkoutInput } from '@personallife/contracts';
import { ValidationError } from '../common/errors/domain-error';

/**
 * RN10: the workouts of a sheet and the items of a workout are ordered. The client sends an `order` on each
 * row; this function makes sure that the orders are unique inside their list and normalizes them to
 * `0..n-1` in the given order, so the database unique key `(sheetId, order)` never collides.
 */
export function normalizeWorkoutOrders(workouts: WorkoutInput[]): WorkoutInput[] {
  const errors: { path: string; message: string }[] = [];
  assertUniqueOrders(
    workouts.map((w) => w.order),
    'workouts',
    errors,
  );
  const workoutIds = workouts.map((w) => w.id).filter((id): id is string => id !== undefined);
  if (new Set(workoutIds).size !== workoutIds.length)
    errors.push({ path: 'workouts', message: 'Duplicated workout id' });
  const itemIds: string[] = [];
  workouts.forEach((workout, index) => {
    assertUniqueOrders(
      workout.items.map((i) => i.order),
      `workouts[${index}].items`,
      errors,
    );
    for (const item of workout.items) if (item.id !== undefined) itemIds.push(item.id);
  });
  if (new Set(itemIds).size !== itemIds.length)
    errors.push({ path: 'workouts', message: 'Duplicated item id' });
  if (errors.length > 0) throw new ValidationError('Orders must be unique', errors);

  return [...workouts]
    .sort((a, b) => a.order - b.order)
    .map((workout, order) => ({
      ...workout,
      order,
      items: [...workout.items]
        .sort((a, b) => a.order - b.order)
        .map((item, itemOrder) => ({ ...item, order: itemOrder })),
    }));
}

function assertUniqueOrders(
  orders: number[],
  path: string,
  errors: { path: string; message: string }[],
): void {
  if (new Set(orders).size !== orders.length) errors.push({ path, message: 'Duplicated order' });
}
