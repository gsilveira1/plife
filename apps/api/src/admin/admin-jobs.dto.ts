import {
  AdminJobActionRequest,
  AdminJobActionResponse,
  AdminJobDetail,
  AdminJobPage,
  AdminJobsOverview,
  ListAdminJobsQuery,
  RunPrimaryJobRequest,
  RunPrimaryJobResponse,
} from '@personallife/contracts';
import { createZodDto } from '../common/zod-dto';

// Requests
export class ListAdminJobsQueryDto extends createZodDto(ListAdminJobsQuery) {}
export class AdminJobActionDto extends createZodDto(AdminJobActionRequest) {}
export class RunPrimaryJobDto extends createZodDto(RunPrimaryJobRequest) {}

// Responses (OpenAPI schemas; the contracts stay the single source)
export class AdminJobsOverviewDto extends createZodDto(AdminJobsOverview) {}
export class AdminJobPageDto extends createZodDto(AdminJobPage) {}
export class AdminJobDetailDto extends createZodDto(AdminJobDetail) {}
export class AdminJobActionResponseDto extends createZodDto(AdminJobActionResponse) {}
export class RunPrimaryJobResponseDto extends createZodDto(RunPrimaryJobResponse) {}
