import { Controller, Get, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { PlatformPlanCatalog } from '@personallife/contracts';
import { RequirePermission } from '../authz/decorators';
import type { RequestWithPrincipal, UserPrincipal } from '../authz/principal';
import { ProblemDetailsDto } from '../common/response-dtos';
import { PlatformPlanCatalogDto } from './dto';
import { PlatformPlansService } from './platform-plans.service';

function userOf(request: RequestWithPrincipal): UserPrincipal {
  if (request.principal?.kind !== 'user') throw new Error('User principal expected');
  return request.principal;
}

@ApiTags('platform')
@ApiBearerAuth()
@ApiResponse({
  status: 'default',
  description: 'Error (RFC 9457 Problem Details)',
  type: ProblemDetailsDto,
})
@Controller('v1/platform')
export class PlatformPlansController {
  constructor(private readonly plans: PlatformPlansService) {}

  @RequirePermission('tenant:read')
  @Get('plans')
  @ApiOperation({
    summary:
      'RN43: the platform plans in the order FREE, START, PRO, STUDIO, with the client limit, the monthly price, and the plan of the tenant. Read only.',
  })
  @ApiOkResponse({ type: PlatformPlanCatalogDto })
  catalog(@Req() request: RequestWithPrincipal): Promise<PlatformPlanCatalog> {
    return this.plans.catalog(userOf(request));
  }
}
