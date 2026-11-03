import {
  Body,
  Controller,
  Get,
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
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { HEADERS } from '@personallife/contracts';
import type {
  AdminTenantWhatsappConfig,
  ConnectWhatsappInstanceResponse,
  PublishWhatsappBotResponse,
  SendClientWhatsappMessageResponse,
  SetWhatsappBotResponse,
  TenantWhatsappStatus,
  WhatsappPlatformConfig,
} from '@personallife/contracts';
import type { Request } from 'express';
import { Audited } from '../audit/audited.decorator';
import { RequirePermission } from '../authz/decorators';
import { userOf } from '../authz/principal';
import type { RequestWithPrincipal } from '../authz/principal';
import { ProblemDetailsDto } from '../common/response-dtos';
import {
  AdminTenantWhatsappConfigDto,
  ConnectWhatsappInstanceDto,
  ConnectWhatsappInstanceResponseDto,
  PublishWhatsappBotResponseDto,
  SendClientWhatsappMessageDto,
  SendClientWhatsappMessageResponseDto,
  SetWhatsappBotDto,
  SetWhatsappBotResponseDto,
  TenantWhatsappStatusDto,
  UpdateTenantWhatsappDto,
  UpdateWhatsappPlatformConfigDto,
  WhatsappPlatformConfigDto,
} from './botcenter.dto';
import { BotCenterWhatsappService } from './botcenter-whatsapp.service';

const errorResponse = ApiResponse({
  status: 'default',
  description: 'Error (RFC 9457 Problem Details)',
  type: ProblemDetailsDto,
});

@ApiTags('admin')
@ApiBearerAuth()
@errorResponse
@Controller('v1/admin')
export class AdminWhatsappController {
  constructor(private readonly whatsapp: BotCenterWhatsappService) {}

  @RequirePermission('platform:config:manage')
  @Audited('admin.whatsapp.config.read')
  @Get('whatsapp/config')
  @ApiOperation({
    summary: 'Reads platform-level WhatsApp BotCenter plan inclusion and add-on price.',
  })
  @ApiOkResponse({ type: WhatsappPlatformConfigDto })
  getConfig(): Promise<WhatsappPlatformConfig> {
    return this.whatsapp.getPlatformConfig();
  }

  @RequirePermission('platform:config:manage')
  @Put('whatsapp/config')
  @ApiOperation({
    summary:
      'Updates platform-level WhatsApp BotCenter plan inclusion and add-on price. Audit `admin.whatsapp.config.change`.',
  })
  @ApiOkResponse({ type: WhatsappPlatformConfigDto })
  updateConfig(
    @Req() request: RequestWithPrincipal,
    @Body() body: UpdateWhatsappPlatformConfigDto,
  ): Promise<WhatsappPlatformConfig> {
    return this.whatsapp.updatePlatformConfig(userOf(request), body);
  }

  @RequirePermission('platform:tenants:read')
  @Audited('admin.tenant.whatsapp.read')
  @Get('tenants/:id/whatsapp')
  @ApiOperation({
    summary: 'Reads a tenant WhatsApp BotCenter entitlement override and instance status.',
  })
  @ApiOkResponse({ type: AdminTenantWhatsappConfigDto })
  getTenantWhatsapp(
    @Param('id', ParseUUIDPipe) tenantId: string,
  ): Promise<AdminTenantWhatsappConfig> {
    return this.whatsapp.getAdminTenantWhatsapp(tenantId);
  }

  @RequirePermission('platform:tenants:manage')
  @Put('tenants/:id/whatsapp')
  @ApiOperation({
    summary:
      'Updates a tenant WhatsApp BotCenter entitlement override (`enabled: true | false | null`). Audit `admin.tenant.whatsapp`.',
  })
  @ApiOkResponse({ type: AdminTenantWhatsappConfigDto })
  updateTenantWhatsapp(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) tenantId: string,
    @Body() body: UpdateTenantWhatsappDto,
  ): Promise<AdminTenantWhatsappConfig> {
    return this.whatsapp.updateAdminTenantWhatsapp(userOf(request), tenantId, body);
  }
}

@ApiTags('whatsapp')
@ApiBearerAuth()
@errorResponse
@Controller('v1')
export class BotCenterWhatsappController {
  constructor(private readonly whatsapp: BotCenterWhatsappService) {}

  @RequirePermission('tenant:read')
  @Get('whatsapp/status')
  @ApiOperation({
    summary:
      'Reads the current tenant WhatsApp BotCenter entitlement, instance status, and rate limit.',
  })
  @ApiOkResponse({ type: TenantWhatsappStatusDto })
  getStatus(@Req() request: RequestWithPrincipal): Promise<TenantWhatsappStatus> {
    return this.whatsapp.getTenantStatus(userOf(request));
  }

  @RequirePermission('tenant:manage')
  @Post('whatsapp/instance/connect')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Provisions and initiates QR code or pairing code connection for the tenant WhatsApp instance in BotCenter.',
  })
  @ApiOkResponse({ type: ConnectWhatsappInstanceResponseDto })
  connectInstance(
    @Req() request: RequestWithPrincipal,
    @Body() body: ConnectWhatsappInstanceDto,
  ): Promise<ConnectWhatsappInstanceResponse> {
    return this.whatsapp.connectInstance(userOf(request), body);
  }

  @RequirePermission('tenant:manage')
  @Post('whatsapp/bot/publish')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Publishes the PersonalLife conversational state machine (`personallife-assistant`) to BotCenter for the tenant instance.',
  })
  @ApiOkResponse({ type: PublishWhatsappBotResponseDto })
  publishBot(@Req() request: RequestWithPrincipal): Promise<PublishWhatsappBotResponse> {
    return this.whatsapp.publishBot(userOf(request));
  }

  @RequirePermission('tenant:manage')
  @Put('whatsapp/bot')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Activates or deactivates the PersonalLife conversational state machine for this tenant in BotCenter.',
  })
  @ApiOkResponse({ type: SetWhatsappBotResponseDto })
  setBot(
    @Req() request: RequestWithPrincipal,
    @Body() body: SetWhatsappBotDto,
  ): Promise<SetWhatsappBotResponse> {
    return this.whatsapp.setBotEnabled(userOf(request), body.enabled);
  }

  @RequirePermission('client:write')
  @Post('clients/:id/whatsapp/messages')
  @HttpCode(201)
  @ApiOperation({
    summary:
      'Sends a WhatsApp message (workout reminder, magic link, evaluation reminder, or custom text) to a client via BotCenter.',
  })
  @ApiCreatedResponse({ type: SendClientWhatsappMessageResponseDto })
  sendClientMessage(
    @Req() request: RequestWithPrincipal & Request,
    @Param('id', ParseUUIDPipe) clientId: string,
    @Body() body: SendClientWhatsappMessageDto,
  ): Promise<SendClientWhatsappMessageResponse> {
    const idempotencyKey =
      typeof request.header === 'function'
        ? (request.header(HEADERS.idempotencyKey) ?? undefined)
        : undefined;
    return this.whatsapp.sendClientMessage(userOf(request), clientId, body, idempotencyKey);
  }
}
