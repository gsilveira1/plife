import {
  CreateSheetRequest,
  DuplicateSheetQuery,
  ListSheetsQuery,
  Sheet,
  SheetPage,
  SheetWithExercises,
  UpdateSheetRequest,
} from '@personallife/contracts';
import { createZodDto } from '../common/zod-dto';
import { z } from 'zod';

export class CreateSheetDto extends createZodDto(CreateSheetRequest) {}
export class UpdateSheetDto extends createZodDto(UpdateSheetRequest) {}
export class ListSheetsQueryDto extends createZodDto(ListSheetsQuery) {}
export class DuplicateSheetQueryDto extends createZodDto(DuplicateSheetQuery) {}

/** `GET /v1/sheets`: every sheet the user can read, newest first, with an optional client filter. */
export const ListAllSheetsQuery = ListSheetsQuery.extend({ clientId: z.uuid().optional() });
export type ListAllSheetsQuery = z.infer<typeof ListAllSheetsQuery>;
export class ListAllSheetsQueryDto extends createZodDto(ListAllSheetsQuery) {}

/** Response schemas for the OpenAPI document. */
export class SheetDto extends createZodDto(Sheet) {}
export class SheetPageDto extends createZodDto(SheetPage) {}
export class SheetWithExercisesDto extends createZodDto(SheetWithExercises) {}
