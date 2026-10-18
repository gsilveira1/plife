import {
  AppendSetsRequest,
  CursorQuery,
  FinishSessionRequest,
  LinkSheetResponse,
  ListSessionsQuery,
  ProgressQuery,
  ProgressResponse,
  SessionPage,
  StartSessionRequest,
  TrainerDashboard,
  TrainingSession,
} from '@personallife/contracts';
import { createZodDto } from '../common/zod-dto';

// Request bodies and queries (validated by the global `ZodValidationPipe`).
export class StartSessionDto extends createZodDto(StartSessionRequest) {}
export class AppendSetsDto extends createZodDto(AppendSetsRequest) {}
export class FinishSessionDto extends createZodDto(FinishSessionRequest) {}
export class HistoryQueryDto extends createZodDto(CursorQuery) {}
export class ListSessionsQueryDto extends createZodDto(ListSessionsQuery) {}
export class ProgressQueryDto extends createZodDto(ProgressQuery) {}

// Response schemas for the OpenAPI document.
export class TrainingSessionDto extends createZodDto(TrainingSession) {}
export class SessionPageDto extends createZodDto(SessionPage) {}
export class ProgressResponseDto extends createZodDto(ProgressResponse) {}
export class TrainerDashboardDto extends createZodDto(TrainerDashboard) {}
export class LinkSheetResponseDto extends createZodDto(LinkSheetResponse) {}
