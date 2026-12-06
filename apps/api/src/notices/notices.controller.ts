import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { NoticeCountDto as NoticeCount, NoticeListDto } from '@personallife/contracts';
import { userOf } from '../authz/principal';
import type { RequestWithPrincipal } from '../authz/principal';
import { Authenticated } from '../common/decorators/authenticated.decorator';
import { ProblemDetailsDto } from '../common/response-dtos';
import { NoticeCountDto, NoticeListQueryDto, NoticePageDto } from './dto';
import { NoticesService } from './notices.service';

/**
 * The in-app notices of the caller (notices plan, step 2). Every route needs a user session and no RBAC
 * permission (`@Authenticated()`): each user reads and changes only the own notices. A user without an
 * active tenant gets 403.
 */
@ApiTags('notices')
@ApiBearerAuth()
@ApiResponse({
  status: 'default',
  description: 'Error (RFC 9457 Problem Details)',
  type: ProblemDetailsDto,
})
@Controller('v1/notices')
export class NoticesController {
  constructor(private readonly notices: NoticesService) {}

  @Authenticated()
  @Get('count')
  @ApiOperation({
    summary: 'The number of notices of the caller that are not read and not resolved.',
  })
  @ApiOkResponse({ type: NoticeCountDto })
  count(@Req() request: RequestWithPrincipal): Promise<NoticeCount> {
    return this.notices.count(userOf(request));
  }

  @Authenticated()
  @Get()
  @ApiOperation({
    summary:
      'Lists the notices of the caller, newest event first (cursor pagination). `tab=unread` (default) excludes the read and the resolved notices.',
  })
  @ApiOkResponse({ type: NoticePageDto })
  list(
    @Req() request: RequestWithPrincipal,
    @Query() query: NoticeListQueryDto,
  ): Promise<NoticeListDto> {
    return this.notices.list(userOf(request), query);
  }

  @Authenticated()
  @Post('read-all')
  @HttpCode(204)
  @ApiOperation({ summary: 'Marks all the notices of the caller as read.' })
  @ApiNoContentResponse()
  async markAllRead(@Req() request: RequestWithPrincipal): Promise<void> {
    await this.notices.markAllRead(userOf(request));
  }

  @Authenticated()
  @Post(':id/read')
  @HttpCode(204)
  @ApiOperation({
    summary:
      'Marks one notice of the caller as read. 404 when the caller has no notice with this id.',
  })
  @ApiNoContentResponse()
  async markRead(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.notices.markRead(userOf(request), id);
  }
}
