import { Controller, Get, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { LinkAssessmentsResponse, SkinfoldEvolution } from '@personallife/contracts';
import { RequireLinkScope } from '../authz/decorators';
import type { LinkPrincipal, RequestWithPrincipal } from '../authz/principal';
import { ProblemDetailsDto } from '../common/response-dtos';
import { AssessmentsService } from './assessments.service';
import { LinkAssessmentsResponseDto, SkinfoldEvolutionDto } from './dto';

function linkOf(request: RequestWithPrincipal): LinkPrincipal {
  if (request.principal?.kind !== 'link') throw new Error('Link principal expected');
  return request.principal;
}

/** Client page: the "Avaliações" tab (RN35). The `MagicLinkGuard` authenticates through the global guard. */
@ApiTags('link')
@ApiBearerAuth()
@ApiResponse({
  status: 'default',
  description: 'Error (RFC 9457 Problem Details)',
  type: ProblemDetailsDto,
})
@Controller('v1/link')
export class LinkAssessmentsController {
  constructor(private readonly assessments: AssessmentsService) {}

  @RequireLinkScope('assessments:view')
  @Get('assessments')
  @ApiOperation({ summary: 'Assessments of the client: only the types whose flag is on (RN35)' })
  @ApiOkResponse({ type: LinkAssessmentsResponseDto })
  list(@Req() request: RequestWithPrincipal): Promise<LinkAssessmentsResponse> {
    return this.assessments.listForLink(linkOf(request));
  }

  @RequireLinkScope('assessments:view')
  @Get('assessments/skinfold/evolution')
  @ApiOperation({ summary: 'Evolution of fat percentage and weight for the client (RN35)' })
  @ApiOkResponse({ type: SkinfoldEvolutionDto })
  evolution(@Req() request: RequestWithPrincipal): Promise<SkinfoldEvolution> {
    return this.assessments.evolutionForLink(linkOf(request));
  }
}
