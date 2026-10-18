import {
  Body,
  Controller,
  Get,
  HttpCode,
  Injectable,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { PipeTransform } from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { AdminQueueName } from '@personallife/contracts';
import type {
  AdminJobActionResponse,
  AdminJobDetail,
  AdminJobPage,
  AdminJobsOverview,
  RunPrimaryJobResponse,
} from '@personallife/contracts';
import { Audited } from '../audit/audited.decorator';
import { RequirePermission } from '../authz/decorators';
import type { RequestWithPrincipal, UserPrincipal } from '../authz/principal';
import { ValidationError } from '../common/errors/domain-error';
import { ProblemDetailsDto } from '../common/response-dtos';
import {
  AdminJobActionDto,
  AdminJobActionResponseDto,
  AdminJobDetailDto,
  AdminJobPageDto,
  AdminJobsOverviewDto,
  ListAdminJobsQueryDto,
  RunPrimaryJobDto,
  RunPrimaryJobResponseDto,
} from './admin-jobs.dto';
import { AdminJobsService } from './admin-jobs.service';

function adminOf(request: RequestWithPrincipal): UserPrincipal {
  if (request.principal?.kind !== 'user') throw new Error('User principal expected');
  return request.principal;
}

/** Validates the `:queue` path parameter with the contract (400 when it is not a queue name). */
@Injectable()
export class ParseQueueNamePipe implements PipeTransform<string, string> {
  transform(value: string): string {
    const parsed = AdminQueueName.safeParse(value);
    if (!parsed.success) {
      throw new ValidationError('The queue name is not valid', [
        { path: 'queue', message: 'Invalid queue name' },
      ]);
    }
    return parsed.data;
  }
}

/**
 * The pg-boss panel of the admin console (section 16.3, RN48). Only `PLATFORM_ADMIN` has the permissions.
 * The reads write an audit row through `@Audited`. Each action writes its audit row with the reason in the
 * service, and the answer gives the `auditId`.
 */
@ApiTags('admin')
@ApiBearerAuth()
@ApiResponse({
  status: 'default',
  description: 'Error (RFC 9457 Problem Details)',
  type: ProblemDetailsDto,
})
@Controller('v1/admin/jobs')
export class AdminJobsController {
  constructor(private readonly jobs: AdminJobsService) {}

  @RequirePermission('platform:jobs:read')
  @Audited('admin.jobs.read')
  @Get('overview')
  @ApiOperation({ summary: 'Every queue of the API with the counts in each state and the cron.' })
  @ApiOkResponse({ type: AdminJobsOverviewDto })
  overview(): Promise<AdminJobsOverview> {
    return this.jobs.overview();
  }

  @RequirePermission('platform:jobs:read')
  @Audited('admin.jobs.read')
  @Get()
  @ApiOperation({ summary: 'The jobs, newest first, with filters and a keyset cursor.' })
  @ApiOkResponse({ type: AdminJobPageDto })
  list(@Query() query: ListAdminJobsQueryDto): Promise<AdminJobPage> {
    return this.jobs.list(query);
  }

  @RequirePermission('platform:jobs:manage')
  @Post('run')
  @HttpCode(202)
  @ApiOperation({
    summary:
      'Sends the primary job of a scheduled type now (optional window). Audit `admin.jobs.run` with the reason.',
  })
  @ApiAcceptedResponse({ type: RunPrimaryJobResponseDto })
  run(
    @Req() request: RequestWithPrincipal,
    @Body() body: RunPrimaryJobDto,
  ): Promise<RunPrimaryJobResponse> {
    return this.jobs.run(adminOf(request), body);
  }

  @RequirePermission('platform:jobs:read')
  @Audited('admin.job.read')
  @Get(':queue/:id')
  @ApiOperation({
    summary: 'One job. `data` and `output` are redacted (RN48) and cut above 8 KB.',
  })
  @ApiOkResponse({ type: AdminJobDetailDto })
  detail(
    @Param('queue', ParseQueueNamePipe) queue: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<AdminJobDetail> {
    return this.jobs.detail(queue, id);
  }

  @RequirePermission('platform:jobs:manage')
  @Post(':queue/:id/retry')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Retries a failed job (409 JOB_STATE_CONFLICT for another state). Audit `admin.jobs.retry`.',
  })
  @ApiOkResponse({ type: AdminJobActionResponseDto })
  retry(
    @Req() request: RequestWithPrincipal,
    @Param('queue', ParseQueueNamePipe) queue: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AdminJobActionDto,
  ): Promise<AdminJobActionResponse> {
    return this.jobs.retry(adminOf(request), queue, id, body.reason);
  }

  @RequirePermission('platform:jobs:manage')
  @Post(':queue/:id/cancel')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Cancels a created, retry, or active job (409 JOB_STATE_CONFLICT for another state). Audit `admin.jobs.cancel`.',
  })
  @ApiOkResponse({ type: AdminJobActionResponseDto })
  cancel(
    @Req() request: RequestWithPrincipal,
    @Param('queue', ParseQueueNamePipe) queue: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AdminJobActionDto,
  ): Promise<AdminJobActionResponse> {
    return this.jobs.cancel(adminOf(request), queue, id, body.reason);
  }
}
