import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { OpenAPIObject } from '@nestjs/swagger';
import { cleanupOpenApiDoc } from 'nestjs-zod';

/**
 * Builds the OpenAPI 3.0 document of the API (`/docs`, `openapi.json`). The DTOs come from
 * `common/zod-dto.ts`, which gives OpenAPI 3.0 types to the Zod schemas (R-A5).
 */
export function buildOpenApi(app: INestApplication): OpenAPIObject {
  const builder = new DocumentBuilder()
    .setTitle('PersonalLife API')
    .setDescription(
      'CRM for personal trainers. Errors follow RFC 9457 Problem Details with a `code` member.',
    )
    .setVersion('0.2.0')
    .addBearerAuth()
    .build();
  return cleanupOpenApiDoc(SwaggerModule.createDocument(app, builder));
}
