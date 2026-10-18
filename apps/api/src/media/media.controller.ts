import { Body, Controller, HttpCode, Post, Req } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { UploadTarget } from '@personallife/contracts';
import { RequirePermission } from '../authz/decorators';
import type { RequestWithPrincipal, UserPrincipal } from '../authz/principal';
import { ProblemDetailsDto } from '../common/response-dtos';
import { CreateUploadDto, UploadTargetDto } from './dto';
import { MediaFeature } from './media-feature.guard';
import { MediaService } from './media.service';

function userOf(request: RequestWithPrincipal): UserPrincipal {
  if (request.principal?.kind !== 'user') throw new Error('User principal expected');
  return request.principal;
}

@ApiTags('media')
@ApiBearerAuth()
@ApiResponse({
  status: 'default',
  description: 'Error (RFC 9457 Problem Details)',
  type: ProblemDetailsDto,
})
@Controller('v1/media')
@MediaFeature()
export class MediaController {
  constructor(private readonly media: MediaService) {}

  @RequirePermission('media:upload')
  @Post('uploads')
  @HttpCode(201)
  @ApiOperation({
    summary:
      'Issues a pre-signed PUT URL for one file. The browser uploads directly to the object storage.',
  })
  @ApiCreatedResponse({ type: UploadTargetDto })
  createUpload(
    @Req() request: RequestWithPrincipal,
    @Body() body: CreateUploadDto,
  ): Promise<UploadTarget> {
    return this.media.createUpload(userOf(request), body);
  }
}
