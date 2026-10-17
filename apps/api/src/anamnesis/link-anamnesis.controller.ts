import { Body, Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { LinkAnamnesisView } from '@personallife/contracts';
import { RequireLinkScope } from '../authz/decorators';
import type { LinkPrincipal, RequestWithPrincipal } from '../authz/principal';
import { LinkAnamnesisViewDto, ProblemDetailsDto } from '../common/response-dtos';
import { AnamnesisService } from './anamnesis.service';
import { SubmitAnamnesisDto } from './dto';

function linkOf(request: RequestWithPrincipal): LinkPrincipal {
  if (request.principal?.kind !== 'link') throw new Error('Link principal expected');
  return request.principal;
}

/** Client page routes of the anamnesis link (RN19). The body limit of 1 MB is set in `bootstrap.ts`. */
@ApiTags('link')
@ApiBearerAuth()
@ApiResponse({
  status: 'default',
  description: 'Error (RFC 9457 Problem Details)',
  type: ProblemDetailsDto,
})
@Controller('v1/link/anamnesis')
export class LinkAnamnesisController {
  constructor(private readonly anamneses: AnamnesisService) {}

  @RequireLinkScope('anamnesis:view')
  @Get()
  @ApiOperation({ summary: 'Questions of the request (and the answers after the submission)' })
  @ApiOkResponse({ type: LinkAnamnesisViewDto })
  view(@Req() request: RequestWithPrincipal): Promise<LinkAnamnesisView> {
    return this.anamneses.linkView(linkOf(request));
  }

  @RequireLinkScope('anamnesis:submit')
  @Post()
  @HttpCode(200)
  @ApiOperation({
    summary: 'Single submission (RN19). A second call answers 409 ANAMNESIS_ALREADY_SUBMITTED.',
  })
  @ApiOkResponse({ type: LinkAnamnesisViewDto })
  submit(
    @Req() request: RequestWithPrincipal,
    @Body() body: SubmitAnamnesisDto,
  ): Promise<LinkAnamnesisView> {
    return this.anamneses.submit(linkOf(request), body);
  }
}
