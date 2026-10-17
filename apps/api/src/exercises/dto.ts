import {
  Exercise,
  ExercisePage,
  ListExercisesQuery,
  SaveExerciseRequest,
} from '@personallife/contracts';
import { createZodDto } from 'nestjs-zod';

export class SaveExerciseDto extends createZodDto(SaveExerciseRequest) {}
export class ListExercisesQueryDto extends createZodDto(ListExercisesQuery) {}

/** Response schemas for the OpenAPI document. */
export class ExerciseDto extends createZodDto(Exercise) {}
export class ExercisePageDto extends createZodDto(ExercisePage) {}
