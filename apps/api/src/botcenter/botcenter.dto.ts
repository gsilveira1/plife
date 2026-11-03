import {
  AdminTenantWhatsappConfig,
  BotCenterBotCallbackAckResponse,
  BotCenterBotCallbackRequest,
  BotCenterEligibilityRequest,
  BotCenterEligibilityResponse,
  BotCenterWebhookAckResponse,
  BotCenterWebhookEventEnvelope,
  ConnectWhatsappInstanceRequest,
  ConnectWhatsappInstanceResponse,
  PublishWhatsappBotResponse,
  SendClientWhatsappMessageRequest,
  SendClientWhatsappMessageResponse,
  SetWhatsappBotRequest,
  SetWhatsappBotResponse,
  TenantWhatsappStatus,
  UpdateTenantWhatsappRequest,
  UpdateWhatsappPlatformConfigRequest,
  WhatsappPlatformConfig,
} from '@personallife/contracts';
import { createZodDto } from '../common/zod-dto';

export class BotCenterWebhookEventDto extends createZodDto(BotCenterWebhookEventEnvelope) {}
export class BotCenterWebhookAckDto extends createZodDto(BotCenterWebhookAckResponse) {}
export class BotCenterBotCallbackDto extends createZodDto(BotCenterBotCallbackRequest) {}
export class BotCenterBotCallbackAckDto extends createZodDto(BotCenterBotCallbackAckResponse) {}
export class BotCenterEligibilityDto extends createZodDto(BotCenterEligibilityRequest) {}
export class BotCenterEligibilityResponseDto extends createZodDto(BotCenterEligibilityResponse) {}

export class WhatsappPlatformConfigDto extends createZodDto(WhatsappPlatformConfig) {}
export class UpdateWhatsappPlatformConfigDto extends createZodDto(
  UpdateWhatsappPlatformConfigRequest,
) {}
export class AdminTenantWhatsappConfigDto extends createZodDto(AdminTenantWhatsappConfig) {}
export class UpdateTenantWhatsappDto extends createZodDto(UpdateTenantWhatsappRequest) {}
export class TenantWhatsappStatusDto extends createZodDto(TenantWhatsappStatus) {}
export class ConnectWhatsappInstanceDto extends createZodDto(ConnectWhatsappInstanceRequest) {}
export class ConnectWhatsappInstanceResponseDto extends createZodDto(
  ConnectWhatsappInstanceResponse,
) {}
export class PublishWhatsappBotResponseDto extends createZodDto(PublishWhatsappBotResponse) {}
export class SetWhatsappBotDto extends createZodDto(SetWhatsappBotRequest) {}
export class SetWhatsappBotResponseDto extends createZodDto(SetWhatsappBotResponse) {}
export class SendClientWhatsappMessageDto extends createZodDto(SendClientWhatsappMessageRequest) {}
export class SendClientWhatsappMessageResponseDto extends createZodDto(
  SendClientWhatsappMessageResponse,
) {}
