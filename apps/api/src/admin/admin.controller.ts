import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type {
  AdminTenantDetail,
  AdminUserDetail,
  AdminUserPage,
  AnamnesisTemplate,
  AuditPage,
  Exercise,
  ExerciseImportResult,
  ExercisePage,
  PlatformConfig,
  PlatformStats,
  TenantAccessResponse,
  TenantPage,
} from '@personallife/contracts';
import { Audited } from '../audit/audited.decorator';
import { RequirePermission } from '../authz/decorators';
import type { RequestWithPrincipal, UserPrincipal } from '../authz/principal';
import { ProblemDetailsDto } from '../common/response-dtos';
import { AUTH_THROTTLE } from '../common/throttle';
import { AuditQueryService } from './audit-query.service';
import { ConfigService } from './config.service';
import {
  AdminTenantDetailDto,
  AdminUserDetailDto,
  AdminUserPageDto,
  AnamnesisTemplateDto,
  AuditPageDto,
  CreatePlatformUserDto,
  ExerciseDto,
  ExerciseImportResultDto,
  ExercisePageDto,
  ListAuditQueryDto,
  ListExerciseLibraryQueryDto,
  ListTenantsQueryDto,
  ListUsersQueryDto,
  PlatformConfigDto,
  PlatformStatsDto,
  SaveExerciseDto,
  SavePlatformTemplateDto,
  TenantAccessDto,
  TenantAccessResponseDto,
  TenantPageDto,
  UpdatePlatformConfigDto,
  UpdateTenantPlanDto,
} from './dto';
import { ExerciseLibraryService } from './exercise-library.service';
import { PlatformUsersService } from './platform-users.service';
import { TemplateService } from './template.service';
import { TenantsService } from './tenants.service';

function adminOf(request: RequestWithPrincipal): UserPrincipal {
  if (request.principal?.kind !== 'user') throw new Error('User principal expected');
  return request.principal;
}

const errorResponse = ApiResponse({
  status: 'default',
  description: 'Error (RFC 9457 Problem Details)',
  type: ProblemDetailsDto,
});

/**
 * Console admin (section 7.4). Every route needs a platform permission and every route writes an audit row:
 * reads through `@Audited`, writes with a reason inside their transaction.
 */
@ApiTags('admin')
@ApiBearerAuth()
@errorResponse
@Controller('v1/admin')
export class AdminTenantsController {
  constructor(private readonly tenants: TenantsService) {}

  @RequirePermission('platform:tenants:read')
  @Audited('admin.stats.read')
  @Get('stats')
  @ApiOkResponse({ type: PlatformStatsDto })
  stats(): Promise<PlatformStats> {
    return this.tenants.stats();
  }

  @RequirePermission('platform:tenants:read')
  @Audited('admin.tenants.read')
  @Get('tenants')
  @ApiOkResponse({ type: TenantPageDto })
  list(@Query() query: ListTenantsQueryDto): Promise<TenantPage> {
    return this.tenants.list(query);
  }

  @RequirePermission('platform:tenants:read')
  @Audited('admin.tenant.read')
  @Get('tenants/:id')
  @ApiOkResponse({ type: AdminTenantDetailDto })
  detail(@Param('id', ParseUUIDPipe) tenantId: string): Promise<AdminTenantDetail> {
    return this.tenants.detail(tenantId);
  }

  @RequirePermission('platform:tenants:manage')
  @Put('tenants/:id/plan')
  @ApiOperation({
    summary: 'Changes the plan by hand (MVP). Audit `admin.tenant.plan` with the reason.',
  })
  @ApiOkResponse({ type: AdminTenantDetailDto })
  updatePlan(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) tenantId: string,
    @Body() body: UpdateTenantPlanDto,
  ): Promise<AdminTenantDetail> {
    return this.tenants.updatePlan(adminOf(request), tenantId, body);
  }

  @RequirePermission('platform:tenants:impersonate')
  @Throttle({ default: AUTH_THROTTLE })
  @Post('tenants/:id/access')
  @HttpCode(201)
  @ApiOperation({
    summary:
      'RN05: access with reason. Writes `admin.tenant.access` and returns a 30-minute token with the TENANT_OWNER role of the tenant.',
  })
  @ApiCreatedResponse({ type: TenantAccessResponseDto })
  access(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) tenantId: string,
    @Body() body: TenantAccessDto,
  ): Promise<TenantAccessResponse> {
    return this.tenants.access(adminOf(request), tenantId, body.reason);
  }
}

@ApiTags('admin')
@ApiBearerAuth()
@errorResponse
@Controller('v1/admin/users')
export class AdminUsersController {
  constructor(private readonly users: PlatformUsersService) {}

  @RequirePermission('platform:users:manage')
  @Audited('admin.users.read')
  @Get()
  @ApiOkResponse({ type: AdminUserPageDto })
  list(@Query() query: ListUsersQueryDto): Promise<AdminUserPage> {
    return this.users.list(query);
  }

  @RequirePermission('platform:users:manage')
  @Throttle({ default: AUTH_THROTTLE })
  @Post()
  @HttpCode(201)
  @ApiOperation({
    summary: 'Creates a platform user with one PLATFORM membership (MFA at first login).',
  })
  @ApiCreatedResponse({ type: AdminUserDetailDto })
  create(
    @Req() request: RequestWithPrincipal,
    @Body() body: CreatePlatformUserDto,
  ): Promise<AdminUserDetail> {
    return this.users.create(adminOf(request), body);
  }

  @RequirePermission('platform:users:manage')
  @Delete(':id/memberships/:membershipId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Removes a platform role. The last PLATFORM_ADMIN answers 409.' })
  async removeMembership(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) userId: string,
    @Param('membershipId', ParseUUIDPipe) membershipId: string,
  ): Promise<void> {
    await this.users.removeMembership(adminOf(request), userId, membershipId);
  }
}

@ApiTags('admin')
@ApiBearerAuth()
@errorResponse
@Controller('v1/admin/config')
export class AdminConfigController {
  constructor(private readonly config: ConfigService) {}

  @RequirePermission('platform:config:manage')
  @Audited('admin.config.read')
  @Get()
  @ApiOkResponse({ type: PlatformConfigDto })
  get(): Promise<PlatformConfig> {
    return this.config.get();
  }

  @RequirePermission('platform:config:manage')
  @Put()
  @ApiOperation({
    summary:
      'RN37 and RN43: plan limits, plan prices, and terms version. An absent `planPrices` keeps the stored prices. Audit `admin.config.change`.',
  })
  @ApiOkResponse({ type: PlatformConfigDto })
  update(
    @Req() request: RequestWithPrincipal,
    @Body() body: UpdatePlatformConfigDto,
  ): Promise<PlatformConfig> {
    return this.config.update(adminOf(request), body);
  }
}

@ApiTags('admin')
@ApiBearerAuth()
@errorResponse
@Controller('v1/admin/exercise-library')
export class AdminExerciseLibraryController {
  constructor(private readonly library: ExerciseLibraryService) {}

  @RequirePermission('platform:exercise-library:manage')
  @Audited('admin.exercise-library.read')
  @Get()
  @ApiOkResponse({ type: ExercisePageDto })
  list(@Query() query: ListExerciseLibraryQueryDto): Promise<ExercisePage> {
    return this.library.list(query);
  }

  // A12: the writes record their audit row in the service transaction. `@Audited` is only for the reads.
  @RequirePermission('platform:exercise-library:manage')
  @Post()
  @HttpCode(201)
  @ApiOperation({ summary: 'Creates a platform exercise. Audit `admin.exercise.create`.' })
  @ApiCreatedResponse({ type: ExerciseDto })
  create(@Req() request: RequestWithPrincipal, @Body() body: SaveExerciseDto): Promise<Exercise> {
    return this.library.create(adminOf(request), body);
  }

  @RequirePermission('platform:exercise-library:manage')
  @Throttle({ default: AUTH_THROTTLE })
  @Post('import')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Runs the seed import (SEED_EXERCISES_FILE or the download) and returns the counts. Audit `admin.exercise.import`.',
  })
  @ApiOkResponse({ type: ExerciseImportResultDto })
  import(@Req() request: RequestWithPrincipal): Promise<ExerciseImportResult> {
    return this.library.import(adminOf(request));
  }

  @RequirePermission('platform:exercise-library:manage')
  @Put(':id')
  @ApiOperation({ summary: 'Saves a platform exercise. Audit `admin.exercise.save`.' })
  @ApiOkResponse({ type: ExerciseDto })
  update(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) exerciseId: string,
    @Body() body: SaveExerciseDto,
  ): Promise<Exercise> {
    return this.library.update(adminOf(request), exerciseId, body);
  }
}

@ApiTags('admin')
@ApiBearerAuth()
@errorResponse
@Controller('v1/admin/anamnesis-template')
export class AdminTemplateController {
  constructor(private readonly templates: TemplateService) {}

  @RequirePermission('platform:anamnesis-template:manage')
  @Audited('admin.anamnesis-template.read')
  @Get()
  @ApiOkResponse({ type: AnamnesisTemplateDto })
  latest(): Promise<AnamnesisTemplate> {
    return this.templates.latest();
  }

  @RequirePermission('platform:anamnesis-template:manage')
  @Audited('admin.anamnesis-template.save')
  @Put()
  @ApiOperation({ summary: 'Saves a new version of the platform template (tenantId = null).' })
  @ApiOkResponse({ type: AnamnesisTemplateDto })
  save(@Body() body: SavePlatformTemplateDto): Promise<AnamnesisTemplate> {
    return this.templates.saveNewVersion(body);
  }
}

@ApiTags('admin')
@ApiBearerAuth()
@errorResponse
@Controller('v1/admin/audit')
export class AdminAuditController {
  constructor(private readonly audit: AuditQueryService) {}

  @RequirePermission('platform:audit:read')
  @Audited('admin.audit.read')
  @Get()
  @ApiOkResponse({ type: AuditPageDto })
  list(@Query() query: ListAuditQueryDto): Promise<AuditPage> {
    return this.audit.list(query);
  }
}
