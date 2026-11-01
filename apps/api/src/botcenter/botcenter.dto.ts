import {
  BotCenterBotCallbackAckResponse,
  BotCenterBotCallbackRequest,
  BotCenterWebhookAckResponse,
  BotCenterWebhookEventEnvelope,
} from '@personallife/contracts';
import { createZodDto } from '../common/zod-dto';

export class BotCenterWebhookEventDto extends createZodDto(BotCenterWebhookEventEnvelope) {}
export class BotCenterWebhookAckDto extends createZodDto(BotCenterWebhookAckResponse) {}
export class BotCenterBotCallbackDto extends createZodDto(BotCenterBotCallbackRequest) {}
export class BotCenterBotCallbackAckDto extends createZodDto(BotCenterBotCallbackAckResponse) {}
