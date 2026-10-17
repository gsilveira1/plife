import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { PinoNestLogger } from './logger';
import { TelemetryInterceptor } from './telemetry.interceptor';

@Module({
  providers: [PinoNestLogger, { provide: APP_INTERCEPTOR, useClass: TelemetryInterceptor }],
  exports: [PinoNestLogger],
})
export class TelemetryModule {}
