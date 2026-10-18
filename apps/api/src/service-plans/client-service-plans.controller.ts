import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Put, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { ClientServicePlanHistory } from '@personallife/contracts';
import { RequirePermission } from '../authz/decorators';
import { userOf } from '../authz/principal';
import type { RequestWithPrincipal } from '../authz/principal';
import { ProblemDetailsDto } from '../common/response-dtos';
import { ClientServicePlansService } from './client-service-plans.service';
import { AssignClientServicePlanDto, ClientServicePlanHistoryDto } from './dto';

/**
 * The plan of one client (section 16.1). The guard checks the service plan permission; the service applies
 * the client ownership rule (`client:read:own` against `client:read:tenant`).
 */
@ApiTags('service-plans')
@ApiBearerAuth()
@ApiResponse({
  status: 'default',
  description: 'Error (RFC 9457 Problem Details)',
  type: ProblemDetailsDto,
})
@Controller('v1/clients')
export class ClientServicePlansController {
  constructor(private readonly clientPlans: ClientServicePlansService) {}

  @RequirePermission('service-plan:read')
  @Get(':id/service-plan')
  @ApiOperation({ summary: 'The current plan of the client and the ended periods, newest first.' })
  @ApiOkResponse({ type: ClientServicePlanHistoryDto })
  history(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ClientServicePlanHistory> {
    return this.clientPlans.history(userOf(request), id);
  }

  @RequirePermission('service-plan:write')
  @Put(':id/service-plan')
  @ApiOperation({
    summary:
      'Gives a plan to the client. The current plan ends on `startsOn`. 409 SERVICE_PLAN_INACTIVE for an inactive plan.',
  })
  @ApiOkResponse({ type: ClientServicePlanHistoryDto })
  assign(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AssignClientServicePlanDto,
  ): Promise<ClientServicePlanHistory> {
    return this.clientPlans.assign(userOf(request), id, body);
  }

  @RequirePermission('service-plan:write')
  @Delete(':id/service-plan')
  @ApiOperation({
    summary: 'Ends the current plan today. 404 when the client has no current plan.',
  })
  @ApiOkResponse({ type: ClientServicePlanHistoryDto })
  end(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ClientServicePlanHistory> {
    return this.clientPlans.end(userOf(request), id);
  }
}
