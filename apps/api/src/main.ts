import './load-env';
import 'reflect-metadata';
import { loadConfig } from './config/app-config';
import { createRootLogger, getLogger } from './telemetry/logger';
import { startTelemetry } from './telemetry/otel';

/**
 * Entry point. Telemetry starts before the application modules load (the auto-instrumentation patches
 * `http`, `express`, and `pg` on require), so the application is imported dynamically.
 */
async function main(): Promise<void> {
  const config = loadConfig();
  createRootLogger(config.LOG_LEVEL);
  const logger = getLogger('main');
  const telemetry = await startTelemetry();
  const { createApp } = await import('./bootstrap.js');
  const { app } = await createApp();
  await app.listen(config.PORT, '::');
  logger.info({ port: config.PORT, env: config.NODE_ENV }, 'api listening');

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'shutdown requested');
    await app.close();
    await telemetry?.shutdown();
    process.exit(0);
  };
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
  process.once('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((error: unknown) => {
  getLogger('main').fatal({ err: error }, 'api failed to start');
  process.exit(1);
});
