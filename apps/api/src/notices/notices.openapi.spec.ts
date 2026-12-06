import type { OpenAPIObject } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { buildOpenApi } from '../common/openapi/openapi-document';
import { NoticesController } from './notices.controller';
import { NoticesService } from './notices.service';

type Schema = Record<string, unknown>;

async function documentOfModule(): Promise<OpenAPIObject> {
  const moduleRef = await Test.createTestingModule({
    controllers: [NoticesController],
    providers: [{ provide: NoticesService, useValue: {} }],
  }).compile();
  const app = moduleRef.createNestApplication({ logger: false });
  await app.init();
  try {
    return buildOpenApi(app);
  } finally {
    await app.close();
  }
}

describe('OpenAPI document of the notice routes', () => {
  it('has the four operations of `api.notices` with their responses', async () => {
    const document = await documentOfModule();
    const operations = Object.entries(document.paths).flatMap(([path, item]) =>
      Object.keys(item).map((method) => `${method.toUpperCase()} ${path}`),
    );
    expect(operations.sort()).toEqual(
      [
        'GET /v1/notices',
        'GET /v1/notices/count',
        'POST /v1/notices/{id}/read',
        'POST /v1/notices/read-all',
      ].sort(),
    );
    const responses = (path: string, method: string) =>
      Object.keys(
        (document.paths[path]?.[method as 'get'] as { responses: Schema } | undefined)?.responses ??
          {},
      );
    expect(responses('/v1/notices', 'get')).toContain('200');
    expect(responses('/v1/notices/count', 'get')).toContain('200');
    expect(responses('/v1/notices/{id}/read', 'post')).toContain('204');
    expect(responses('/v1/notices/read-all', 'post')).toContain('204');
    const page = document.components?.schemas?.['NoticePageDto'] as
      { properties?: { items?: { items?: { properties?: Record<string, Schema> } } } } | undefined;
    const notice = page?.properties?.items?.items?.properties;
    expect(notice?.['clientName']).toMatchObject({ type: 'string', nullable: true });
    expect(notice?.['urgent']).toMatchObject({ type: 'boolean' });
  });
});
