import { Module } from '@nestjs/common';
import { BotCenterClientService } from './botcenter-client.service';
import { BotCenterWebhooksController } from './botcenter-webhooks.controller';
import { BotCenterWebhooksService } from './botcenter-webhooks.service';
import {
  AdminWhatsappController,
  BotCenterWhatsappController,
} from './botcenter-whatsapp.controller';
import { BotCenterWhatsappService } from './botcenter-whatsapp.service';
import { ClientEligibilityPolicy } from './client-eligibility.policy';

@Module({
  controllers: [BotCenterWebhooksController, AdminWhatsappController, BotCenterWhatsappController],
  providers: [
    BotCenterClientService,
    BotCenterWhatsappService,
    BotCenterWebhooksService,
    ClientEligibilityPolicy,
  ],
  exports: [
    BotCenterClientService,
    BotCenterWhatsappService,
    BotCenterWebhooksService,
    ClientEligibilityPolicy,
  ],
})
export class BotCenterModule {}
