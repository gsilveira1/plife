export interface WorkoutRef {
  id: string;
  order: number;
}

/**
 * RN21: the workout of the day is the one after the last finished workout, in circular order.
 * Without a finished workout, or when the last finished workout is not in the sheet, it is the first.
 * Returns null when the sheet has no workouts.
 */
export function nextWorkout(
  workouts: readonly WorkoutRef[],
  lastFinishedWorkoutId: string | null,
): string | null {
  if (workouts.length === 0) {
    return null;
  }
  const sorted = [...workouts].sort((a, b) => a.order - b.order);
  const first = sorted[0]!;
  if (lastFinishedWorkoutId === null) {
    return first.id;
  }
  const lastIndex = sorted.findIndex((w) => w.id === lastFinishedWorkoutId);
  if (lastIndex === -1) {
    return first.id;
  }
  return sorted[(lastIndex + 1) % sorted.length]!.id;
}
