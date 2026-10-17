import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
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
import type {
  AnamnesisDetail,
  AnamnesisPage,
  AnamnesisRequestCreated,
} from '@personallife/contracts';
import { RequirePermission } from '../authz/decorators';
import { SkipIdempotency } from '../common/decorators/skip-idempotency.decorator';
import type { RequestWithPrincipal, UserPrincipal } from '../authz/principal';
import {
  AnamnesisDetailDto,
  AnamnesisPageDto,
  AnamnesisRequestCreatedDto,
  ProblemDetailsDto,
} from '../common/response-dtos';
import { AnamnesisService } from './anamnesis.service';
import { ListAnamnesesQueryDto, RequestAnamnesisDto } from './dto';

function userOf(request: RequestWithPrincipal): UserPrincipal {
  if (request.principal?.kind !== 'user') throw new Error('User principal expected');
  return request.principal;
}

/** Anamnesis routes of the trainer area (section 7.4). */
@ApiTags('anamnesis')
@ApiBearerAuth()
@ApiResponse({
  status: 'default',
  description: 'Error (RFC 9457 Problem Details)',
  type: ProblemDetailsDto,
})
@Controller('v1')
export class AnamnesisController {
  constructor(private readonly anamneses: AnamnesisService) {}

  @RequirePermission('anamnesis:request')
  @Post('clients/:id/anamneses')
  @HttpCode(201)
  // The response holds the plain link URL: never store it for an Idempotency-Key replay (S3/A7).
  @SkipIdempotency()
  @ApiOperation({
    summary:
      'Creates an anamnesis request and its link (RN19). The plain URL is returned only here. A previous PENDING request is expired.',
  })
  @ApiCreatedResponse({ type: AnamnesisRequestCreatedDto })
  request(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) clientId: string,
    @Body() body: RequestAnamnesisDto,
  ): Promise<AnamnesisRequestCreated> {
    return this.anamneses.request(userOf(request), clientId, body);
  }

  @RequirePermission('anamnesis:read')
  @Get('clients/:id/anamneses')
  @ApiOperation({ summary: 'Lists the anamneses of a client, newest first (cursor pagination)' })
  @ApiOkResponse({ type: AnamnesisPageDto })
  list(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) clientId: string,
    @Query() query: ListAnamnesesQueryDto,
  ): Promise<AnamnesisPage> {
    return this.anamneses.list(userOf(request), clientId, query);
  }

  @RequirePermission('anamnesis:read')
  @Get('anamneses/:id')
  @ApiOperation({
    summary: 'Reads one anamnesis with the decrypted answers. Writes an audit row (section 9).',
  })
  @ApiOkResponse({ type: AnamnesisDetailDto })
  detail(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) anamnesisId: string,
  ): Promise<AnamnesisDetail> {
    return this.anamneses.detail(userOf(request), anamnesisId);
  }
}
