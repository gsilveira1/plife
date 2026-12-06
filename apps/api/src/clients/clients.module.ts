import { Module } from '@nestjs/common';
import { CryptoModule } from '../crypto/crypto.module';
import { MagicLinksModule } from '../magic-links/magic-links.module';
import { MediaModule } from '../media/media.module';
import { NoticesModule } from '../notices/notices.module';
import { ClientExportRegistry } from './client-export';
import { ClientPurgeRegistry } from './client-purge';
import { ClientsController } from './clients.controller';
import { ClientsRepository } from './clients.repository';
import { ClientsService } from './clients.service';

/**
 * Clients module (phase 1). `AuditModule` and `PoliciesModule` are global.
 * `ClientDataModule` registers the `ClientExportContributor` and the `ClientDataPurger` of each module
 * (see `client-export.ts` and `client-purge.ts`). `MediaModule` gives the storage port for the photo purge.
 * `NoticesModule` resolves the open notices of a deleted client (AV-A1).
 */
@Module({
  imports: [CryptoModule, MagicLinksModule, MediaModule, NoticesModule],
  controllers: [ClientsController],
  providers: [ClientsService, ClientsRepository, ClientExportRegistry, ClientPurgeRegistry],
  exports: [ClientsService, ClientsRepository, ClientExportRegistry, ClientPurgeRegistry],
})
export class ClientsModule {}
