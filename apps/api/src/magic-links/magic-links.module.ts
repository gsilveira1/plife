import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { PoliciesModule } from '../authz/policies.module';
import { CryptoModule } from '../crypto/crypto.module';
import { LinkController } from './link.controller';
import { MagicLinkGuard } from './magic-link.guard';
import { MagicLinksController } from './magic-links.controller';
import { MagicLinksService } from './magic-links.service';

@Module({
  imports: [AuthModule, CryptoModule, AuditModule, PoliciesModule],
  controllers: [MagicLinksController, LinkController],
  providers: [MagicLinksService, MagicLinkGuard],
  exports: [MagicLinksService, MagicLinkGuard],
})
export class MagicLinksModule {}
