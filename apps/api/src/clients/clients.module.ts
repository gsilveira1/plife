import { Module } from '@nestjs/common';
import { CryptoModule } from '../crypto/crypto.module';
import { MagicLinksModule } from '../magic-links/magic-links.module';
import { ClientExportRegistry } from './client-export';
import { ClientsController } from './clients.controller';
import { ClientsRepository } from './clients.repository';
import { ClientsService } from './clients.service';

/**
 * Clients module (phase 1). `AuditModule` and `PoliciesModule` are global.
 * Other modules import this module to register a `ClientExportContributor` (see `client-export.ts`).
 */
@Module({
  imports: [CryptoModule, MagicLinksModule],
  controllers: [ClientsController],
  providers: [ClientsService, ClientsRepository, ClientExportRegistry],
  exports: [ClientsService, ClientsRepository, ClientExportRegistry],
})
export class ClientsModule {}
