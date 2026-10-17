import { Global, Module } from '@nestjs/common';
import { CryptoModule } from '../crypto/crypto.module';
import { PrismaService } from './prisma.service';
import { TenancyService } from './tenancy.service';
import { TenantContext } from './tenant-context';

@Global()
@Module({
  imports: [CryptoModule],
  providers: [TenantContext, PrismaService, TenancyService],
  exports: [TenantContext, PrismaService, TenancyService],
})
export class TenancyModule {}
