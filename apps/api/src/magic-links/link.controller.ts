import { Body, Controller, Get, Header, Headers, HttpCode, Post, Req } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { LinkManifest, UnlockResponse } from '@personallife/contracts';
import { RequireLinkScope } from '../authz/decorators';
import type { LinkPrincipal, RequestWithPrincipal } from '../authz/principal';
import { Public } from '../common/decorators/public.decorator';
import { LinkManifestDto, ProblemDetailsDto, UnlockResponseDto } from '../common/response-dtos';
import { AUTH_THROTTLE } from '../common/throttle';
import { ConsentDto, UnlockDto } from './dto';
import { MagicLinksService } from './magic-links.service';

function linkOf(request: RequestWithPrincipal): LinkPrincipal {
  if (request.principal?.kind !== 'link') throw new Error('Link principal expected');
  return request.principal;
}

/** Client page routes (magic link + PIN, section 7.4). */
@ApiTags('link')
@ApiResponse({
  status: 'default',
  description: 'Error (RFC 9457 Problem Details)',
  type: ProblemDetailsDto,
})
@Controller('v1/link')
export class LinkController {
  constructor(private readonly links: MagicLinksService) {}

  @Public()
  @Throttle({ default: AUTH_THROTTLE })
  @Post('unlock')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Validates the URL token and the PIN. Returns the 30-day link session.',
  })
  @ApiOkResponse({ type: UnlockResponseDto })
  unlock(@Body() body: UnlockDto): Promise<UnlockResponse> {
    return this.links.unlock(body.token, body.pin);
  }

  @RequireLinkScope('consent:accept')
  @ApiBearerAuth()
  @Post('consent')
  @HttpCode(204)
  @ApiOperation({ summary: 'Accepts the terms and the health data consent (RN20)' })
  async consent(@Req() request: RequestWithPrincipal, @Body() body: ConsentDto): Promise<void> {
    await this.links.consent(linkOf(request), body, request.ip);
  }

  @RequireLinkScope('sheet:view')
  @ApiBearerAuth()
  @ApiHeader({
    name: 'X-Link-Token',
    description: 'The plain URL token of the link, sent by the PWA',
  })
  @Get('manifest.webmanifest')
  @Header('Content-Type', 'application/manifest+json')
  @ApiOperation({ summary: 'Manifest of the installed page, scoped to /l/<token> (section 6.4)' })
  @ApiOkResponse({ type: LinkManifestDto })
  manifest(
    @Req() request: RequestWithPrincipal,
    @Headers('x-link-token') token: string | undefined,
  ): Promise<LinkManifest> {
    return this.links.manifest(linkOf(request), token);
  }
}
