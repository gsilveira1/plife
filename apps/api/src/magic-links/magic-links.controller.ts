import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { LinkCreated } from '@personallife/contracts';
import { RequirePermission } from '../authz/decorators';
import { SkipIdempotency } from '../common/decorators/skip-idempotency.decorator';
import type { RequestWithPrincipal, UserPrincipal } from '../authz/principal';
import { LinkCreatedDto, ProblemDetailsDto } from '../common/response-dtos';
import { SetPinDto } from './dto';
import { MagicLinksService } from './magic-links.service';

function userOf(request: RequestWithPrincipal): UserPrincipal {
  if (request.principal?.kind !== 'user') throw new Error('User principal expected');
  return request.principal;
}

/** Trainer routes of the magic links (section 7.4). */
@ApiTags('magic-links')
@ApiBearerAuth()
@ApiResponse({
  status: 'default',
  description: 'Error (RFC 9457 Problem Details)',
  type: ProblemDetailsDto,
})
@Controller('v1')
export class MagicLinksController {
  constructor(private readonly links: MagicLinksService) {}

  @RequirePermission('link:create')
  @Post('clients/:id/link')
  @HttpCode(201)
  // The response holds the plain link URL: never store it for an Idempotency-Key replay (S3/A7).
  @SkipIdempotency()
  @ApiOperation({
    summary: 'Creates or regenerates the CLIENT link. The plain URL is returned only here.',
  })
  @ApiCreatedResponse({ type: LinkCreatedDto })
  create(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) clientId: string,
  ): Promise<LinkCreated> {
    return this.links.createClientLink(userOf(request), clientId);
  }

  @RequirePermission('link:revoke')
  @Delete('links/:id')
  @HttpCode(204)
  async revoke(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) linkId: string,
  ): Promise<void> {
    await this.links.revoke(userOf(request), linkId);
  }

  @RequirePermission('client:pin:reset')
  @Put('clients/:id/pin')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Sets the six-digit PIN. Resets the failure counter and ends the open link sessions.',
  })
  async setPin(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) clientId: string,
    @Body() body: SetPinDto,
  ): Promise<void> {
    await this.links.setPin(userOf(request), clientId, body.pin);
  }
}
