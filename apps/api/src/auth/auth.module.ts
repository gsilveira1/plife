import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { APP_CONFIG } from '../config/app-config';
import type { AppConfig } from '../config/app-config';
import { CryptoModule } from '../crypto/crypto.module';
import { EventJobsModule } from '../jobs/event-jobs';
import { AuthController } from './auth.controller';
import { AuthMailJobs } from './auth-mail.jobs';
import { AuthMailLimits } from './auth-mail-limits';
import { AuthMailQueue, AuthMailSender, EventJobsAuthMailQueue } from './auth-mail.queue';
import { AuthService } from './auth.service';
import { JwtAuthenticator } from './jwt-authenticator';
import { MAIL_PORT } from './mail.port';
import { createMailPort } from './mail-transport';
import { MfaChallengeService } from './mfa-challenge.service';
import { MfaService } from './mfa.service';
import { PendingRegistrationsRepository } from './pending-registrations.repository';
import { RefreshTokenService } from './refresh-token.service';
import { TokenService } from './token.service';

/**
 * Patch 2 (S8, section 16.4): the sign-up with the e-mail confirmation, and the auth e-mails through the
 * event job `auth.mail` (`AuthMailJobs`). `EventJobsModule` has no dependencies, so there is no import cycle
 * with `JobsModule`.
 */
@Module({
  imports: [CryptoModule, AuditModule, EventJobsModule],
  controllers: [AuthController],
  providers: [
    TokenService,
    RefreshTokenService,
    MfaService,
    MfaChallengeService,
    JwtAuthenticator,
    AuthService,
    PendingRegistrationsRepository,
    { provide: AuthMailQueue, useClass: EventJobsAuthMailQueue },
    AuthMailSender,
    AuthMailLimits,
    AuthMailJobs,
    {
      provide: MAIL_PORT,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => createMailPort(config),
    },
  ],
  // Notices plan, step 6: `NoticesModule` sends the urgent notice e-mails through the same mail port.
  exports: [TokenService, JwtAuthenticator, RefreshTokenService, MAIL_PORT],
})
export class AuthModule {}
