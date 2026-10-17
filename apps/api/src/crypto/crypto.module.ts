import { Module } from '@nestjs/common';
import { CryptoService } from './crypto.service';
import { PasswordService } from './password.service';
import { TenantKeyService } from './tenant-key.service';

@Module({
  providers: [CryptoService, PasswordService, TenantKeyService],
  exports: [CryptoService, PasswordService, TenantKeyService],
})
export class CryptoModule {}
