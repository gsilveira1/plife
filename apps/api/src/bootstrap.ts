import { HttpStatus } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { OpenAPIObject } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { cleanupOpenApiDoc } from 'nestjs-zod';
import { AppModule } from './app.module';
import { ProblemDetailsFilter } from './common/errors/problem-details.filter';
import { jsonOnlyMiddleware } from './common/middleware/json-only.middleware';
import { linkHeadersMiddleware } from './common/middleware/link-headers.middleware';
import { requestIdMiddleware } from './common/middleware/request-id.middleware';
import { APP_CONFIG } from './config/app-config';
import type { AppConfig } from './config/app-config';
import { PinoNestLogger } from './telemetry/logger';

const BODY_LIMIT_DEFAULT = '100kb';
const BODY_LIMIT_ANAMNESIS = '1mb';

/** Body limit of 100 kb, raised to 1 MB only for the anamnesis submit (section 9). */
function bodyParser(): (request: Request, response: Response, next: NextFunction) => void {
  const small = express.json({ limit: BODY_LIMIT_DEFAULT, type: 'application/json' });
  const large = express.json({ limit: BODY_LIMIT_ANAMNESIS, type: 'application/json' });
  return (request, response, next) => {
    const parser =
      request.method === 'POST' && request.path === '/v1/link/anamnesis' ? large : small;
    parser(request, response, next);
  };
}

export interface CreatedApp {
  app: NestExpressApplication;
  config: AppConfig;
}

/** Creates and configures the application without listening. Used by `main.ts`, the OpenAPI export, and the tests. */
export async function createApp(): Promise<CreatedApp> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: false,
    logger: new PinoNestLogger(),
    bufferLogs: false,
    abortOnError: false,
  });
  return { app, config: configureApp(app) };
}

/** Applies the HTTP pipeline to a created Nest application. The integration tests call this on a testing module. */
export function configureApp(app: NestExpressApplication): AppConfig {
  const config = app.get<AppConfig>(APP_CONFIG);

  app.set('trust proxy', 1);
  app.use(requestIdMiddleware);
  app.use(linkHeadersMiddleware);
  app.use(helmet({ contentSecurityPolicy: config.isProduction ? undefined : false }));
  app.enableCors({
    origin: config.corsOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Authorization',
      'Content-Type',
      'Idempotency-Key',
      'X-Link-Token',
      'X-App-Version',
      'X-Request-Id',
      'traceparent',
      'tracestate',
    ],
    exposedHeaders: ['X-Request-Id', 'Idempotency-Replayed', 'Retry-After'],
    maxAge: 600,
    optionsSuccessStatus: HttpStatus.NO_CONTENT,
  });
  app.use(cookieParser());
  app.use(jsonOnlyMiddleware);
  app.use(bodyParser());
  app.useGlobalFilters(new ProblemDetailsFilter(config.isProduction));
  app.enableShutdownHooks();

  if (!config.isProduction) {
    SwaggerModule.setup('docs', app, buildOpenApi(app), { jsonDocumentUrl: 'docs-json' });
  }
  return config;
}

export function buildOpenApi(app: INestApplication): OpenAPIObject {
  const builder = new DocumentBuilder()
    .setTitle('PersonalLife API')
    .setDescription(
      'CRM for personal trainers. Errors follow RFC 9457 Problem Details with a `code` member.',
    )
    .setVersion('0.1.0')
    .addBearerAuth()
    .build();
  return cleanupOpenApiDoc(SwaggerModule.createDocument(app, builder));
}
