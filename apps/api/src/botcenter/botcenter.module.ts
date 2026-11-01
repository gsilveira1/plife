import { Module } from '@nestjs/common';
import { BotCenterWebhooksController } from './botcenter-webhooks.controller';
import { BotCenterWebhooksService } from './botcenter-webhooks.service';

@Module({
  controllers: [BotCenterWebhooksController],
  providers: [BotCenterWebhooksService],
  exports: [BotCenterWebhooksService],
})
export class BotCenterModule {}
