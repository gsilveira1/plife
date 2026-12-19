import {
  AdminTenantWhatsappConfig,
  ConnectWhatsappInstanceRequest,
  SendClientWhatsappMessageRequest,
  SendClientWhatsappMessageResponse,
  TenantWhatsappStatus,
  UpdateTenantWhatsappRequest,
  UpdateWhatsappPlatformConfigRequest,
  WhatsappConnectionDto,
  WhatsappPlatformConfig,
} from '@personallife/contracts';
import { createZodDto } from '../common/zod-dto';

export class WhatsappPlatformConfigDto extends createZodDto(WhatsappPlatformConfig) {}
export class UpdateWhatsappPlatformConfigDto extends createZodDto(
  UpdateWhatsappPlatformConfigRequest,
) {}
export class AdminTenantWhatsappConfigDto extends createZodDto(AdminTenantWhatsappConfig) {}
export class UpdateTenantWhatsappDto extends createZodDto(UpdateTenantWhatsappRequest) {}
export class TenantWhatsappStatusDto extends createZodDto(TenantWhatsappStatus) {}
export class ConnectWhatsappInstanceDto extends createZodDto(ConnectWhatsappInstanceRequest) {}
export class WhatsappConnectionResponseDto extends createZodDto(WhatsappConnectionDto) {}
export class SendClientWhatsappMessageDto extends createZodDto(SendClientWhatsappMessageRequest) {}
export class SendClientWhatsappMessageResponseDto extends createZodDto(
  SendClientWhatsappMessageResponse,
) {}
