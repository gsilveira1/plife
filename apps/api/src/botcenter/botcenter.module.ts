import { Module } from '@nestjs/common';
import { BotCenterClientService } from './botcenter-client.service';
import { BotCenterWebhooksController } from './botcenter-webhooks.controller';
import { BotCenterWebhooksService } from './botcenter-webhooks.service';
import {
  AdminWhatsappController,
  BotCenterWhatsappController,
} from './botcenter-whatsapp.controller';
import { BotCenterWhatsappService } from './botcenter-whatsapp.service';

@Module({
  controllers: [
    BotCenterWebhooksController,
    AdminWhatsappController,
    BotCenterWhatsappController,
  ],
  providers: [BotCenterClientService, BotCenterWhatsappService, BotCenterWebhooksService],
  exports: [BotCenterClientService, BotCenterWhatsappService, BotCenterWebhooksService],
})
export class BotCenterModule {}
