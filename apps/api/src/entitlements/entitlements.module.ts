import { Module } from '@nestjs/common';
import { EntitlementsGuard } from './entitlements.guard';
import { EntitlementsService } from './entitlements.service';

/** Feature flags of each client (RN29) and the guard that applies them. */
@Module({
  providers: [EntitlementsService, EntitlementsGuard],
  exports: [EntitlementsService, EntitlementsGuard],
})
export class EntitlementsModule {}
