import { Module } from '@nestjs/common';
import { CryptoModule } from '../crypto/crypto.module';
import { ClientEligibilityPolicy } from './client-eligibility.policy';
import { EvolutionClient } from './evolution-client';
import { EvolutionWebhookController } from './evolution-webhook.controller';
import { WhatsappEntitlementService } from './whatsapp-entitlement.service';
import { WhatsappMessageService } from './whatsapp-message.service';
import { WhatsappSenderService } from './whatsapp-sender.service';
import { AdminWhatsappController, WhatsappController } from './whatsapp.controller';

@Module({
  imports: [CryptoModule],
  controllers: [AdminWhatsappController, WhatsappController, EvolutionWebhookController],
  providers: [
    EvolutionClient,
    WhatsappEntitlementService,
    WhatsappSenderService,
    WhatsappMessageService,
    ClientEligibilityPolicy,
  ],
})
export class WhatsappModule {}
