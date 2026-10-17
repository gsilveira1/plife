import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { APP_CONFIG } from '../config/app-config';
import type { AppConfig } from '../config/app-config';
import { CryptoModule } from '../crypto/crypto.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthenticator } from './jwt-authenticator';
import { LoggingMailAdapter, MAIL_PORT } from './mail.port';
import { MfaChallengeService } from './mfa-challenge.service';
import { MfaService } from './mfa.service';
import { RefreshTokenService } from './refresh-token.service';
import { TokenService } from './token.service';

@Module({
  imports: [CryptoModule, AuditModule],
  controllers: [AuthController],
  providers: [
    TokenService,
    RefreshTokenService,
    MfaService,
    MfaChallengeService,
    JwtAuthenticator,
    AuthService,
    {
      provide: MAIL_PORT,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => new LoggingMailAdapter(config.isProduction),
    },
  ],
  exports: [TokenService, JwtAuthenticator, RefreshTokenService],
})
export class AuthModule {}
