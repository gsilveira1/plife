import {
  AddYoutubeMediaRequest,
  CreateExerciseMediaUploadRequest,
  CreateExerciseMediaUploadResponse,
  ExerciseMedia,
  ExerciseMediaListResponse,
  ReorderExerciseMediaRequest,
  TenantStorageUsage,
} from '@personallife/contracts';
import { createZodDto } from '../common/zod-dto';

/** Request bodies (validated by the global `ZodValidationPipe`). */
export class CreateExerciseMediaUploadDto extends createZodDto(CreateExerciseMediaUploadRequest) {}
export class AddYoutubeMediaDto extends createZodDto(AddYoutubeMediaRequest) {}
export class ReorderExerciseMediaDto extends createZodDto(ReorderExerciseMediaRequest) {}

/** Response schemas for the OpenAPI document. */
export class CreateExerciseMediaUploadResponseDto extends createZodDto(
  CreateExerciseMediaUploadResponse,
) {}
export class ExerciseMediaDto extends createZodDto(ExerciseMedia) {}
export class ExerciseMediaListResponseDto extends createZodDto(ExerciseMediaListResponse) {}
export class TenantStorageUsageDto extends createZodDto(TenantStorageUsage) {}
