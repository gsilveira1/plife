import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { ServicePlan, ServicePlanPage } from '@personallife/contracts';
import { RequirePermission } from '../authz/decorators';
import { userOf } from '../authz/principal';
import type { RequestWithPrincipal } from '../authz/principal';
import { ProblemDetailsDto } from '../common/response-dtos';
import {
  CreateServicePlanDto,
  ListServicePlansQueryDto,
  ServicePlanDto,
  ServicePlanPageDto,
  UpdateServicePlanDto,
} from './dto';
import { ServicePlansService } from './service-plans.service';

/** The service plans of the trainer (section 16.1). The plans belong to the tenant. */
@ApiTags('service-plans')
@ApiBearerAuth()
@ApiResponse({
  status: 'default',
  description: 'Error (RFC 9457 Problem Details)',
  type: ProblemDetailsDto,
})
@Controller('v1/service-plans')
export class ServicePlansController {
  constructor(private readonly plans: ServicePlansService) {}

  @RequirePermission('service-plan:read')
  @Get()
  @ApiOperation({
    summary:
      'Lists the service plans, ordered by name (cursor pagination). Active plans only by default.',
  })
  @ApiOkResponse({ type: ServicePlanPageDto })
  list(
    @Req() request: RequestWithPrincipal,
    @Query() query: ListServicePlansQueryDto,
  ): Promise<ServicePlanPage> {
    return this.plans.list(userOf(request), query);
  }

  @RequirePermission('service-plan:write')
  @Post()
  @HttpCode(201)
  @ApiOperation({
    summary: 'Creates a service plan. 409 CONFLICT when the name exists in the tenant.',
  })
  @ApiCreatedResponse({ type: ServicePlanDto })
  create(
    @Req() request: RequestWithPrincipal,
    @Body() body: CreateServicePlanDto,
  ): Promise<ServicePlan> {
    return this.plans.create(userOf(request), body);
  }

  @RequirePermission('service-plan:read')
  @Get(':id')
  @ApiOkResponse({ type: ServicePlanDto })
  get(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ServicePlan> {
    return this.plans.get(userOf(request), id);
  }

  @RequirePermission('service-plan:write')
  @Patch(':id')
  @ApiOperation({
    summary:
      'Updates the service plan. Optimistic `version`: 409 VERSION_CONFLICT when stale. The client plans keep their price.',
  })
  @ApiOkResponse({ type: ServicePlanDto })
  update(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateServicePlanDto,
  ): Promise<ServicePlan> {
    return this.plans.update(userOf(request), id, body);
  }

  @RequirePermission('service-plan:write')
  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({
    summary:
      'Deletes the service plan. 409 SERVICE_PLAN_IN_USE when a client plan uses or used it.',
  })
  @ApiNoContentResponse()
  async remove(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.plans.remove(userOf(request), id);
  }
}
