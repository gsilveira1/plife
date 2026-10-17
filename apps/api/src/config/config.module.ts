import { Global, Module } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import { APP_CONFIG, loadConfig } from './app-config';
import type { AppConfig } from './app-config';

/** Global module that provides the validated `AppConfig` under the `APP_CONFIG` token. */
@Global()
@Module({})
export class ConfigModule {
  static forRoot(config?: AppConfig): DynamicModule {
    const value = config ?? loadConfig();
    return {
      module: ConfigModule,
      providers: [{ provide: APP_CONFIG, useValue: value }],
      exports: [APP_CONFIG],
    };
  }
}
