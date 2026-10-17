import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { LinkSheetResponse, SessionPage, TrainingSession } from '@personallife/contracts';
import type { Response } from 'express';
import { RequireLinkScope } from '../authz/decorators';
import type { LinkPrincipal, RequestWithPrincipal } from '../authz/principal';
import { ProblemDetailsDto } from '../common/response-dtos';
import {
  AppendSetsDto,
  FinishSessionDto,
  HistoryQueryDto,
  LinkSheetResponseDto,
  SessionPageDto,
  StartSessionDto,
  TrainingSessionDto,
} from './dto';
import { TrainingLogsService } from './training-logs.service';

function linkOf(request: RequestWithPrincipal): LinkPrincipal {
  if (request.principal?.kind !== 'link') throw new Error('Link principal expected');
  return request.principal;
}

/**
 * Client page routes of the training logs (section 7.4). The global `IdempotencyInterceptor` replays
 * a repeated `Idempotency-Key`; the client-generated ids make the writes idempotent without the header too.
 */
@ApiTags('link')
@ApiBearerAuth()
@ApiResponse({
  status: 'default',
  description: 'Error (RFC 9457 Problem Details)',
  type: ProblemDetailsDto,
})
@Controller('v1/link')
export class LinkTrainingController {
  constructor(private readonly logs: TrainingLogsService) {}

  @RequireLinkScope('sheet:view')
  @Get('sheet')
  @ApiOperation({
    summary: 'Active sheet, workout of the day (RN21), open session (RN22), recent sessions',
  })
  @ApiOkResponse({ type: LinkSheetResponseDto })
  sheet(@Req() request: RequestWithPrincipal): Promise<LinkSheetResponse> {
    return this.logs.linkSheet(linkOf(request));
  }

  @RequireLinkScope('session:log')
  @Post('sessions')
  @HttpCode(201)
  @ApiHeader({ name: 'Idempotency-Key', required: false })
  @ApiOperation({
    summary:
      'Starts a session with a client-generated id. The same id returns the existing session (200).',
  })
  @ApiCreatedResponse({ type: TrainingSessionDto })
  @ApiOkResponse({ type: TrainingSessionDto })
  async start(
    @Req() request: RequestWithPrincipal,
    @Res({ passthrough: true }) response: Response,
    @Body() body: StartSessionDto,
  ): Promise<TrainingSession> {
    const result = await this.logs.startFromLink(linkOf(request), body);
    if (!result.created) response.status(200);
    return result.session;
  }

  @RequireLinkScope('session:log')
  @Post('sessions/:id/sets')
  @HttpCode(200)
  @ApiHeader({ name: 'Idempotency-Key', required: false })
  @ApiOperation({ summary: 'Appends sets (RN22). A set id that already exists is ignored.' })
  @ApiOkResponse({ type: TrainingSessionDto })
  appendSets(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) sessionId: string,
    @Body() body: AppendSetsDto,
  ): Promise<TrainingSession> {
    return this.logs.appendSetsFromLink(linkOf(request), sessionId, body);
  }

  @RequireLinkScope('session:log')
  @Patch('sessions/:id')
  @ApiOperation({ summary: 'Finishes the session. A repeat with the same time is accepted.' })
  @ApiOkResponse({ type: TrainingSessionDto })
  finish(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) sessionId: string,
    @Body() body: FinishSessionDto,
  ): Promise<TrainingSession> {
    return this.logs.finishFromLink(linkOf(request), sessionId, body);
  }

  @RequireLinkScope('history:view')
  @Get('history')
  @ApiOperation({ summary: 'Sessions of the client, newest first (cursor pagination)' })
  @ApiOkResponse({ type: SessionPageDto })
  history(
    @Req() request: RequestWithPrincipal,
    @Query() query: HistoryQueryDto,
  ): Promise<SessionPage> {
    return this.logs.linkHistory(linkOf(request), query);
  }
}
