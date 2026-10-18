import type { OpenAPIObject } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { buildOpenApi } from '../common/openapi/openapi-document';
import { ClientServicePlansController } from './client-service-plans.controller';
import { ClientServicePlansService } from './client-service-plans.service';
import { ServicePlansController } from './service-plans.controller';
import { ServicePlansService } from './service-plans.service';

type Schema = Record<string, unknown>;

/** The paths of all the `type` values that are arrays (OpenAPI 3.0 allows only a string). */
function typeArraysOf(node: unknown, at = '#'): string[] {
  if (Array.isArray(node)) return node.flatMap((item, i) => typeArraysOf(item, `${at}/${i}`));
  if (!node || typeof node !== 'object') return [];
  const own = Array.isArray((node as Schema)['type']) ? [at] : [];
  return [
    ...own,
    ...Object.entries(node).flatMap(([key, value]) => typeArraysOf(value, `${at}/${key}`)),
  ];
}

async function documentOfModule(): Promise<OpenAPIObject> {
  const moduleRef = await Test.createTestingModule({
    controllers: [ServicePlansController, ClientServicePlansController],
    providers: [
      { provide: ServicePlansService, useValue: {} },
      { provide: ClientServicePlansService, useValue: {} },
    ],
  }).compile();
  const app = moduleRef.createNestApplication({ logger: false });
  await app.init();
  try {
    return buildOpenApi(app);
  } finally {
    await app.close();
  }
}

describe('OpenAPI document of the service plan routes', () => {
  it('has the eight operations of `api.servicePlans` and OpenAPI 3.0 types only', async () => {
    const document = await documentOfModule();
    const operations = Object.entries(document.paths).flatMap(([path, item]) =>
      Object.keys(item).map((method) => `${method.toUpperCase()} ${path}`),
    );
    expect(operations.sort()).toEqual(
      [
        'GET /v1/service-plans',
        'POST /v1/service-plans',
        'GET /v1/service-plans/{id}',
        'PATCH /v1/service-plans/{id}',
        'DELETE /v1/service-plans/{id}',
        'GET /v1/clients/{id}/service-plan',
        'PUT /v1/clients/{id}/service-plan',
        'DELETE /v1/clients/{id}/service-plan',
      ].sort(),
    );
    expect(typeArraysOf(document)).toEqual([]);
    const plan = document.components?.schemas?.['ServicePlanDto'] as
      { properties?: Record<string, Schema> } | undefined;
    expect(plan?.properties?.['description']).toMatchObject({ type: 'string', nullable: true });
  });
});
