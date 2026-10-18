import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type {
  CreateExerciseMediaUploadResponse,
  ExerciseMedia,
  ExerciseMediaListResponse,
} from '@personallife/contracts';
import { Audited } from '../audit/audited.decorator';
import { RequirePermission } from '../authz/decorators';
import type { RequestWithPrincipal } from '../authz/principal';
import { ProblemDetailsDto } from '../common/response-dtos';
import { MEDIA_UPLOAD_THROTTLE } from '../common/throttle';
import {
  AddYoutubeMediaDto,
  CreateExerciseMediaUploadDto,
  CreateExerciseMediaUploadResponseDto,
  ExerciseMediaDto,
  ExerciseMediaListResponseDto,
  ReorderExerciseMediaDto,
} from '../exercise-media/dto';
import { ExerciseMediaService } from '../exercise-media/exercise-media.service';
import type { MediaOwnerScope } from '../exercise-media/media-owner-scope';
import { PlatformMediaScopes } from './platform-media-scopes';

/**
 * The media of the platform library (patch 1, section 15.6, RN39): the same operations as the trainer
 * routes, for `tenantId = null`, without a storage quota. The writes record `admin.exercise-media.*` audit
 * rows in their transaction; the read uses `@Audited`.
 */
@ApiTags('admin')
@ApiBearerAuth()
@ApiResponse({
  status: 'default',
  description: 'Error (RFC 9457 Problem Details)',
  type: ProblemDetailsDto,
})
@Controller('v1/admin/exercise-library')
export class AdminExerciseLibraryMediaController {
  constructor(
    private readonly media: ExerciseMediaService,
    private readonly scopes: PlatformMediaScopes,
  ) {}

  @RequirePermission('platform:exercise-library:manage')
  @Throttle({ default: MEDIA_UPLOAD_THROTTLE })
  @Post(':id/media/uploads')
  @HttpCode(201)
  @ApiOperation({
    summary:
      'Creates a PENDING platform item and a pre-signed PUT into the raw bucket. 409 MEDIA_LIMIT_REACHED (RN36).',
  })
  @ApiCreatedResponse({ type: CreateExerciseMediaUploadResponseDto })
  createUpload(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) exerciseId: string,
    @Body() body: CreateExerciseMediaUploadDto,
  ): Promise<CreateExerciseMediaUploadResponse> {
    return this.media.createUpload(this.scopeOf(request), exerciseId, body);
  }

  @RequirePermission('platform:exercise-library:manage')
  @Throttle({ default: MEDIA_UPLOAD_THROTTLE })
  @Post(':id/media/youtube')
  @HttpCode(201)
  @ApiOperation({ summary: 'Adds a YouTube video to a platform exercise, READY at once.' })
  @ApiCreatedResponse({ type: ExerciseMediaDto })
  addYoutube(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) exerciseId: string,
    @Body() body: AddYoutubeMediaDto,
  ): Promise<ExerciseMedia> {
    return this.media.addYoutube(this.scopeOf(request), exerciseId, body);
  }

  @RequirePermission('platform:exercise-library:manage')
  @Throttle({ default: MEDIA_UPLOAD_THROTTLE })
  @Post(':id/media/:mediaId/complete')
  @HttpCode(202)
  @ApiOperation({ summary: 'Confirms the upload of a platform item and sends it to processing.' })
  @ApiAcceptedResponse({ type: ExerciseMediaDto })
  complete(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) exerciseId: string,
    @Param('mediaId', ParseUUIDPipe) mediaId: string,
  ): Promise<ExerciseMedia> {
    return this.media.complete(this.scopeOf(request), exerciseId, mediaId);
  }

  @RequirePermission('platform:exercise-library:manage')
  @Audited('admin.exercise-media.read')
  @Get(':id/media')
  @ApiOperation({ summary: 'The platform items of a platform exercise, with their status.' })
  @ApiOkResponse({ type: ExerciseMediaListResponseDto })
  list(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) exerciseId: string,
  ): Promise<ExerciseMediaListResponse> {
    return this.media.list(this.scopeOf(request), exerciseId);
  }

  @RequirePermission('platform:exercise-library:manage')
  @Put(':id/media/order')
  @ApiOperation({ summary: 'Sets the order of all the platform items of the exercise.' })
  @ApiOkResponse({ type: ExerciseMediaListResponseDto })
  reorder(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) exerciseId: string,
    @Body() body: ReorderExerciseMediaDto,
  ): Promise<ExerciseMediaListResponse> {
    return this.media.reorder(this.scopeOf(request), exerciseId, body.ids);
  }

  @RequirePermission('platform:exercise-library:manage')
  @Delete(':id/media/:mediaId')
  @HttpCode(204)
  @ApiOperation({
    summary:
      'Removes a platform item (soft delete). The raw original of an item that is not READY is deleted at once.',
  })
  @ApiNoContentResponse()
  async remove(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) exerciseId: string,
    @Param('mediaId', ParseUUIDPipe) mediaId: string,
  ): Promise<void> {
    await this.media.remove(this.scopeOf(request), exerciseId, mediaId);
  }

  private scopeOf(request: RequestWithPrincipal): MediaOwnerScope {
    if (request.principal?.kind !== 'user') throw new Error('User principal expected');
    return this.scopes.forAdmin(request.principal);
  }
}
