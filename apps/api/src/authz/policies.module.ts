import { Global, Module } from '@nestjs/common';
import { PermissionResolver } from './permission-resolver.service';
import { PolicyService } from './policies';

/** Policies and the permission resolver, without the guard, so that feature modules can import them freely. */
@Global()
@Module({
  providers: [PolicyService, PermissionResolver],
  exports: [PolicyService, PermissionResolver],
})
export class PoliciesModule {}
