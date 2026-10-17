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
import type {
  ProgressResponse,
  SessionPage,
  TrainerDashboard,
  TrainingSession,
} from '@personallife/contracts';
import type { Response } from 'express';
import { RequirePermission } from '../authz/decorators';
import type { RequestWithPrincipal, UserPrincipal } from '../authz/principal';
import { ProblemDetailsDto } from '../common/response-dtos';
import {
  ListSessionsQueryDto,
  ProgressQueryDto,
  ProgressResponseDto,
  SessionPageDto,
  StartSessionDto,
  TrainerDashboardDto,
  TrainingSessionDto,
} from './dto';
import { TrainingLogsService } from './training-logs.service';

function userOf(request: RequestWithPrincipal): UserPrincipal {
  if (request.principal?.kind !== 'user') throw new Error('User principal expected');
  return request.principal;
}

/** Trainer routes of the training logs (section 7.4, phases 4 and 5). */
@ApiTags('training-logs')
@ApiBearerAuth()
@ApiResponse({
  status: 'default',
  description: 'Error (RFC 9457 Problem Details)',
  type: ProblemDetailsDto,
})
@Controller('v1')
export class TrainingLogsController {
  constructor(private readonly logs: TrainingLogsService) {}

  @RequirePermission('training-log:write')
  @Post('clients/:id/sessions')
  @HttpCode(201)
  @ApiHeader({ name: 'Idempotency-Key', required: false })
  @ApiOperation({
    summary:
      'Records an in-person session (RN25). May carry the sets and the finish time in one call. The same id returns the existing session (200).',
  })
  @ApiCreatedResponse({ type: TrainingSessionDto })
  @ApiOkResponse({ type: TrainingSessionDto })
  async create(
    @Req() request: RequestWithPrincipal,
    @Res({ passthrough: true }) response: Response,
    @Param('id', ParseUUIDPipe) clientId: string,
    @Body() body: StartSessionDto,
  ): Promise<TrainingSession> {
    const result = await this.logs.startFromTrainer(userOf(request), clientId, body);
    if (!result.created) response.status(200);
    return result.session;
  }

  @RequirePermission('training-log:read')
  @Get('clients/:id/sessions')
  @ApiOperation({
    summary: 'Sessions of a client, newest first, with optional sheet and date filters',
  })
  @ApiOkResponse({ type: SessionPageDto })
  list(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) clientId: string,
    @Query() query: ListSessionsQueryDto,
  ): Promise<SessionPage> {
    return this.logs.listSessions(userOf(request), clientId, query);
  }

  @RequirePermission('training-log:read')
  @Get('clients/:id/progress')
  @ApiOperation({
    summary: 'Progress of one exercise: best load and volume for each finished session',
  })
  @ApiOkResponse({ type: ProgressResponseDto })
  progress(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) clientId: string,
    @Query() query: ProgressQueryDto,
  ): Promise<ProgressResponse> {
    return this.logs.progress(userOf(request), clientId, query);
  }

  @RequirePermission('training-log:read')
  @Get('dashboard')
  @ApiOperation({ summary: 'Dashboard of the trainer (phase 5)' })
  @ApiOkResponse({ type: TrainerDashboardDto })
  dashboard(@Req() request: RequestWithPrincipal): Promise<TrainerDashboard> {
    return this.logs.dashboard(userOf(request));
  }
}
