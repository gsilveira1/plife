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
import type {
  AdminTenantWhatsappConfig,
  SendClientWhatsappMessageResponse,
  TenantWhatsappStatus,
  WhatsappConnectionDto,
  WhatsappPlatformConfig,
} from '@personallife/contracts';
import { Audited } from '../audit/audited.decorator';
import { RequirePermission } from '../authz/decorators';
import { userOf } from '../authz/principal';
import type { RequestWithPrincipal } from '../authz/principal';
import { SkipIdempotency } from '../common/decorators/skip-idempotency.decorator';
import { ProblemDetailsDto } from '../common/response-dtos';
import {
  AdminTenantWhatsappConfigDto,
  ConnectWhatsappInstanceDto,
  SendClientWhatsappMessageDto,
  SendClientWhatsappMessageResponseDto,
  TenantWhatsappStatusDto,
  UpdateTenantWhatsappDto,
  UpdateWhatsappPlatformConfigDto,
  WhatsappConnectionResponseDto,
  WhatsappPlatformConfigDto,
} from './dto';
import { WhatsappEntitlementService } from './whatsapp-entitlement.service';
import { WhatsappMessageService } from './whatsapp-message.service';
import { WhatsappSenderService } from './whatsapp-sender.service';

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
  constructor(private readonly entitlement: WhatsappEntitlementService) {}

  @RequirePermission('platform:config:manage')
  @Audited('admin.whatsapp.config.read')
  @Get('whatsapp/config')
  @ApiOperation({
    summary: 'Reads platform-level WhatsApp plan inclusion and add-on price.',
  })
  @ApiOkResponse({ type: WhatsappPlatformConfigDto })
  getConfig(): Promise<WhatsappPlatformConfig> {
    return this.entitlement.getPlatformConfig();
  }

  @RequirePermission('platform:config:manage')
  @Put('whatsapp/config')
  @ApiOperation({
    summary:
      'Updates platform-level WhatsApp plan inclusion and add-on price. Audit `admin.whatsapp.config.change`.',
  })
  @ApiOkResponse({ type: WhatsappPlatformConfigDto })
  updateConfig(
    @Req() request: RequestWithPrincipal,
    @Body() body: UpdateWhatsappPlatformConfigDto,
  ): Promise<WhatsappPlatformConfig> {
    return this.entitlement.updatePlatformConfig(userOf(request), body);
  }

  @RequirePermission('platform:tenants:read')
  @Audited('admin.tenant.whatsapp.read')
  @Get('tenants/:id/whatsapp')
  @ApiOperation({
    summary: 'Reads a tenant WhatsApp entitlement override and instance status.',
  })
  @ApiOkResponse({ type: AdminTenantWhatsappConfigDto })
  getTenantWhatsapp(
    @Param('id', ParseUUIDPipe) tenantId: string,
  ): Promise<AdminTenantWhatsappConfig> {
    return this.entitlement.getAdminTenant(tenantId);
  }

  @RequirePermission('platform:tenants:manage')
  @Put('tenants/:id/whatsapp')
  @ApiOperation({
    summary:
      'Updates a tenant WhatsApp entitlement override (`enabled: true | false | null`). Audit `admin.tenant.whatsapp`.',
  })
  @ApiOkResponse({ type: AdminTenantWhatsappConfigDto })
  updateTenantWhatsapp(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) tenantId: string,
    @Body() body: UpdateTenantWhatsappDto,
  ): Promise<AdminTenantWhatsappConfig> {
    return this.entitlement.updateAdminTenant(userOf(request), tenantId, body);
  }
}

@ApiTags('whatsapp')
@ApiBearerAuth()
@errorResponse
@Controller('v1')
export class WhatsappController {
  constructor(
    private readonly entitlement: WhatsappEntitlementService,
    private readonly senders: WhatsappSenderService,
    private readonly messages: WhatsappMessageService,
  ) {}

  @RequirePermission('tenant:read')
  @Get('whatsapp/status')
  @ApiOperation({ summary: 'Reads the WhatsApp entitlement and the number of the current tenant.' })
  @ApiOkResponse({ type: TenantWhatsappStatusDto })
  getStatus(@Req() request: RequestWithPrincipal): Promise<TenantWhatsappStatus> {
    return this.entitlement.getTenantStatus(userOf(request));
  }

  /** The response holds a secret (the pairing code), so the idempotency store must not keep it. */
  @SkipIdempotency()
  @RequirePermission('tenant:manage')
  @Post('whatsapp/instance/connect')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Starts the pairing of the WhatsApp number of the tenant (QR code or pairing code).',
  })
  @ApiOkResponse({ type: WhatsappConnectionResponseDto })
  connectInstance(
    @Req() request: RequestWithPrincipal,
    @Body() body: ConnectWhatsappInstanceDto,
  ): Promise<WhatsappConnectionDto> {
    return this.senders.connect(userOf(request), body);
  }

  @RequirePermission('tenant:manage')
  @Get('whatsapp/instance/connection')
  @ApiOperation({
    summary: 'Reads the live connection of the number, with the current QR code or pairing code.',
  })
  @ApiOkResponse({ type: WhatsappConnectionResponseDto })
  getConnection(@Req() request: RequestWithPrincipal): Promise<WhatsappConnectionDto> {
    return this.senders.getConnection(userOf(request));
  }

  @RequirePermission('client:write')
  @Post('clients/:id/whatsapp/messages')
  @HttpCode(201)
  @ApiOperation({
    summary:
      'Sends a WhatsApp message (workout reminder, magic link, evaluation reminder, or custom text) to a client from the number of the tenant.',
  })
  @ApiCreatedResponse({ type: SendClientWhatsappMessageResponseDto })
  sendClientMessage(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) clientId: string,
    @Body() body: SendClientWhatsappMessageDto,
  ): Promise<SendClientWhatsappMessageResponse> {
    return this.messages.sendToClient(userOf(request), clientId, body);
  }
}
