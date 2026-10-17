import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { AnamnesisTemplate, AnamnesisTemplateList } from '@personallife/contracts';
import { RequirePermission } from '../authz/decorators';
import type { RequestWithPrincipal, UserPrincipal } from '../authz/principal';
import {
  AnamnesisTemplateDto,
  AnamnesisTemplateListDto,
  ProblemDetailsDto,
} from '../common/response-dtos';
import { AnamnesisTemplatesService } from './anamnesis-templates.service';
import { SaveTemplateDto } from './dto';

function userOf(request: RequestWithPrincipal): UserPrincipal {
  if (request.principal?.kind !== 'user') throw new Error('User principal expected');
  return request.principal;
}

/** Anamnesis templates of the trainer area (section 7.4). */
@ApiTags('anamnesis')
@ApiBearerAuth()
@ApiResponse({
  status: 'default',
  description: 'Error (RFC 9457 Problem Details)',
  type: ProblemDetailsDto,
})
@Controller('v1/anamnesis-templates')
export class AnamnesisTemplatesController {
  constructor(private readonly templates: AnamnesisTemplatesService) {}

  @RequirePermission('anamnesis-template:read')
  @Get()
  @ApiOperation({
    summary: 'Lists the platform template and the tenant templates (latest version of each name)',
  })
  @ApiOkResponse({ type: AnamnesisTemplateListDto })
  list(@Req() request: RequestWithPrincipal): Promise<AnamnesisTemplateList> {
    return this.templates.list(userOf(request));
  }

  @RequirePermission('anamnesis-template:read')
  @Get(':id')
  @ApiOkResponse({ type: AnamnesisTemplateDto })
  get(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<AnamnesisTemplate> {
    return this.templates.get(userOf(request), id);
  }

  @RequirePermission('anamnesis-template:manage')
  @Post()
  @HttpCode(201)
  @ApiOperation({
    summary: 'Saves a new version of a tenant template (the platform template is read-only)',
  })
  @ApiCreatedResponse({ type: AnamnesisTemplateDto })
  save(
    @Req() request: RequestWithPrincipal,
    @Body() body: SaveTemplateDto,
  ): Promise<AnamnesisTemplate> {
    return this.templates.save(userOf(request), body);
  }
}
