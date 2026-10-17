/**
 * The mapping of the CC0 base lives in `@personallife/contracts` (`exercise-mapping.ts`) since wave 2,
 * because the admin console imports the library at run time with the same function. This file keeps the
 * seed import path stable.
 */
export { EXERCISE_SOURCE, mapExercise } from '@personallife/contracts';
export type { MappedExercise, MappingResult, RawExercise } from '@personallife/contracts';
