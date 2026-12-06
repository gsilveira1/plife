import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { PoliciesModule } from '../authz/policies.module';
import { CryptoModule } from '../crypto/crypto.module';
import { MagicLinksModule } from '../magic-links/magic-links.module';
import { NoticesModule } from '../notices/notices.module';
import { AnamnesisExpiryService } from './anamnesis-expiry.service';
import { AnamnesisExportService } from './anamnesis-export.service';
import { AnamnesisTemplatesController } from './anamnesis-templates.controller';
import { AnamnesisTemplatesService } from './anamnesis-templates.service';
import { AnamnesisController } from './anamnesis.controller';
import { AnamnesisService } from './anamnesis.service';
import { LinkAnamnesisController } from './link-anamnesis.controller';

/**
 * Phase 2 "Anamnese": templates, requests with links, encrypted answers, audit on read, RN38 alert,
 * and the lazy expiry. `AnamnesisExportService` is exported for the LGPD export of the clients slice.
 * The module imports `NoticesModule` for the anamnesis notices. `NoticesModule` does not import this
 * module, so there is no import cycle.
 */
@Module({
  imports: [CryptoModule, AuditModule, PoliciesModule, MagicLinksModule, NoticesModule],
  controllers: [AnamnesisTemplatesController, AnamnesisController, LinkAnamnesisController],
  providers: [
    AnamnesisTemplatesService,
    AnamnesisExpiryService,
    AnamnesisService,
    AnamnesisExportService,
  ],
  exports: [AnamnesisService, AnamnesisExpiryService, AnamnesisExportService],
})
export class AnamnesisModule {}
