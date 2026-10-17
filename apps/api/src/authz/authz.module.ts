import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthModule } from '../auth/auth.module';
import { MagicLinksModule } from '../magic-links/magic-links.module';
import { PermissionsGuard } from './permissions.guard';
import { PoliciesModule } from './policies.module';

@Module({
  imports: [AuthModule, MagicLinksModule, PoliciesModule],
  providers: [{ provide: APP_GUARD, useClass: PermissionsGuard }],
})
export class AuthzModule {}
