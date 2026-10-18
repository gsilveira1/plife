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
import type {
  CreateExerciseMediaUploadResponse,
  ExerciseMedia,
  ExerciseMediaListResponse,
  TenantStorageUsage,
} from '@personallife/contracts';
import { RequirePermission } from '../authz/decorators';
import type { RequestWithPrincipal, UserPrincipal } from '../authz/principal';
import { ProblemDetailsDto } from '../common/response-dtos';
import { MediaUploadThrottle } from '../common/media-upload-throttle.guard';
import {
  AddYoutubeMediaDto,
  CreateExerciseMediaUploadDto,
  CreateExerciseMediaUploadResponseDto,
  ExerciseMediaDto,
  ExerciseMediaListResponseDto,
  ReorderExerciseMediaDto,
  TenantStorageUsageDto,
} from './dto';
import { MediaFeature } from '../media/media-feature.guard';
import { ExerciseMediaService } from './exercise-media.service';
import { TenantMediaScopes } from './media-owner-scope';
import type { MediaOwnerScope } from './media-owner-scope';

function userOf(request: RequestWithPrincipal): UserPrincipal {
  if (request.principal?.kind !== 'user') throw new Error('User principal expected');
  return request.principal;
}

/** Documented error answers of the media routes (RFC 9457 Problem Details). */
const ERRORS = {
  limit: '409 MEDIA_LIMIT_REACHED: the exercise already has 6 items of this owner (RN36).',
  inFlight:
    '409 MEDIA_LIMIT_REACHED with reason IN_FLIGHT: the tenant has the maximum of items in PENDING or PROCESSING (MEDIA_MAX_IN_FLIGHT_PER_TENANT).',
  quota: '409 STORAGE_QUOTA_EXCEEDED: the file does not fit in the free storage of the plan.',
};

/** Exercise media of the trainer area (patch 1, section 15.6). The tenant owns the items (RN37). */
@ApiTags('exercise-media')
@ApiBearerAuth()
@ApiResponse({
  status: 'default',
  description: 'Error (RFC 9457 Problem Details)',
  type: ProblemDetailsDto,
})
@Controller('v1/exercises')
@MediaFeature()
export class ExerciseMediaController {
  constructor(
    private readonly media: ExerciseMediaService,
    private readonly scopes: TenantMediaScopes,
  ) {}

  @RequirePermission('exercise-media:write')
  @MediaUploadThrottle()
  @Post(':id/media/uploads')
  @HttpCode(201)
  @ApiOperation({
    summary: `Creates a PENDING item and a pre-signed PUT into the raw bucket (RN36, RN40, RN42). ${ERRORS.limit} ${ERRORS.inFlight} ${ERRORS.quota}`,
  })
  @ApiCreatedResponse({ type: CreateExerciseMediaUploadResponseDto })
  createUpload(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) exerciseId: string,
    @Body() body: CreateExerciseMediaUploadDto,
  ): Promise<CreateExerciseMediaUploadResponse> {
    return this.media.createUpload(this.scopeOf(request), exerciseId, body);
  }

  @RequirePermission('exercise-media:write')
  @MediaUploadThrottle()
  @Post(':id/media/youtube')
  @HttpCode(201)
  @ApiOperation({ summary: `Adds a YouTube video, READY at once (RN36, RN42). ${ERRORS.limit}` })
  @ApiCreatedResponse({ type: ExerciseMediaDto })
  addYoutube(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) exerciseId: string,
    @Body() body: AddYoutubeMediaDto,
  ): Promise<ExerciseMedia> {
    return this.media.addYoutube(this.scopeOf(request), exerciseId, body);
  }

  @RequirePermission('exercise-media:write')
  @MediaUploadThrottle()
  @Post(':id/media/:mediaId/complete')
  @HttpCode(202)
  @ApiOperation({
    summary:
      'Confirms the upload and sends the item to processing. Idempotent. 409 when the file is not in the storage; 400 when it is larger than declared.',
  })
  @ApiAcceptedResponse({ type: ExerciseMediaDto })
  complete(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) exerciseId: string,
    @Param('mediaId', ParseUUIDPipe) mediaId: string,
  ): Promise<ExerciseMedia> {
    return this.media.complete(this.scopeOf(request), exerciseId, mediaId);
  }

  @RequirePermission('exercise:read')
  @Get(':id/media')
  @ApiOperation({
    summary:
      'The items of the tenant and of the platform with their status, and the list that the client sees (RN38).',
  })
  @ApiOkResponse({ type: ExerciseMediaListResponseDto })
  list(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) exerciseId: string,
  ): Promise<ExerciseMediaListResponse> {
    return this.media.list(this.scopeOf(request), exerciseId);
  }

  @RequirePermission('exercise-media:write')
  @Put(':id/media/order')
  @ApiOperation({ summary: 'Sets the order of all the items of the tenant for the exercise.' })
  @ApiOkResponse({ type: ExerciseMediaListResponseDto })
  reorder(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) exerciseId: string,
    @Body() body: ReorderExerciseMediaDto,
  ): Promise<ExerciseMediaListResponse> {
    return this.media.reorder(this.scopeOf(request), exerciseId, body.ids);
  }

  @RequirePermission('exercise-media:write')
  @Delete(':id/media/:mediaId')
  @HttpCode(204)
  @ApiOperation({
    summary:
      'Removes an item of the tenant (soft delete, RN41). The raw original of an item that is not READY is deleted at once.',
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
    return this.scopes.forUser(userOf(request));
  }
}

/** `GET /v1/tenant/storage` (section 15.6): the storage in use and the limit of the plan. */
@ApiTags('exercise-media')
@ApiBearerAuth()
@ApiResponse({
  status: 'default',
  description: 'Error (RFC 9457 Problem Details)',
  type: ProblemDetailsDto,
})
@Controller('v1/tenant')
@MediaFeature()
export class TenantStorageController {
  constructor(
    private readonly media: ExerciseMediaService,
    private readonly scopes: TenantMediaScopes,
  ) {}

  @RequirePermission('tenant:read')
  @Get('storage')
  @ApiOperation({
    summary: 'The bytes of exercise media in use and the storage limit of the plan.',
  })
  @ApiOkResponse({ type: TenantStorageUsageDto })
  storage(@Req() request: RequestWithPrincipal): Promise<TenantStorageUsage> {
    return this.media.storageUsage(this.scopes.forUser(userOf(request)));
  }
}
