import {
  AdminTenantDetail,
  AdminUserDetail,
  AdminUserPage,
  AnamnesisTemplate,
  AuditPage,
  CreatePlatformUserRequest,
  Exercise,
  ExerciseImportResult,
  ExercisePage,
  ListAuditQuery,
  ListExerciseLibraryQuery,
  ListTenantsQuery,
  ListUsersQuery,
  PlatformConfig,
  PlatformStats,
  SaveExerciseRequest,
  SavePlatformTemplateRequest,
  TenantAccessRequest,
  TenantAccessResponse,
  TenantPage,
  UpdatePlatformConfigRequest,
  UpdateTenantPlanRequest,
} from '@personallife/contracts';
import { createZodDto } from '../common/zod-dto';

// Requests
export class ListTenantsQueryDto extends createZodDto(ListTenantsQuery) {}
export class UpdateTenantPlanDto extends createZodDto(UpdateTenantPlanRequest) {}
export class TenantAccessDto extends createZodDto(TenantAccessRequest) {}
export class ListUsersQueryDto extends createZodDto(ListUsersQuery) {}
export class CreatePlatformUserDto extends createZodDto(CreatePlatformUserRequest) {}
export class PlatformConfigDto extends createZodDto(PlatformConfig) {}
/** Patch 2: the body of `PUT /v1/admin/config`. An absent `planPrices` keeps the stored prices. */
export class UpdatePlatformConfigDto extends createZodDto(UpdatePlatformConfigRequest) {}
export class ListExerciseLibraryQueryDto extends createZodDto(ListExerciseLibraryQuery) {}
export class SaveExerciseDto extends createZodDto(SaveExerciseRequest) {}
export class SavePlatformTemplateDto extends createZodDto(SavePlatformTemplateRequest) {}
export class ListAuditQueryDto extends createZodDto(ListAuditQuery) {}

// Responses (OpenAPI schemas; the contracts stay the single source)
export class TenantPageDto extends createZodDto(TenantPage) {}
export class AdminTenantDetailDto extends createZodDto(AdminTenantDetail) {}
export class TenantAccessResponseDto extends createZodDto(TenantAccessResponse) {}
export class PlatformStatsDto extends createZodDto(PlatformStats) {}
export class AdminUserPageDto extends createZodDto(AdminUserPage) {}
export class AdminUserDetailDto extends createZodDto(AdminUserDetail) {}
export class ExercisePageDto extends createZodDto(ExercisePage) {}
export class ExerciseDto extends createZodDto(Exercise) {}
export class ExerciseImportResultDto extends createZodDto(ExerciseImportResult) {}
export class AnamnesisTemplateDto extends createZodDto(AnamnesisTemplate) {}
export class AuditPageDto extends createZodDto(AuditPage) {}
