import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse } from '@nestjs/swagger';
import type { OpenAPIObject } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { ExerciseMediaDto } from '../../exercise-media/dto';
import { ExerciseDto } from '../../exercises/dto';
import { buildOpenApi } from './openapi-document';

@Controller('openapi-probe')
class ProbeController {
  @Get('exercise')
  @ApiOkResponse({ type: ExerciseDto })
  exercise(): void {}

  @Get('media')
  @ApiOkResponse({ type: ExerciseMediaDto })
  media(): void {}
}

type Schema = Record<string, unknown>;

function propertyOf(document: OpenAPIObject, schema: string, property: string): Schema {
  const component = document.components?.schemas?.[schema] as
    { properties?: Record<string, Schema> } | undefined;
  const value = component?.properties?.[property];
  if (!value) throw new Error(`${schema}.${property} is not in the document`);
  return value;
}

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

const NULLABLE_SCALARS: [string, string, string][] = [
  ['ExerciseDto', 'nameEn', 'string'],
  ['ExerciseDto', 'description', 'string'],
  ['ExerciseDto', 'met', 'number'],
  ['ExerciseDto', 'mediaUrl', 'string'],
  ['ExerciseMediaDto', 'caption', 'string'],
  ['ExerciseMediaDto', 'source', 'string'],
  ['ExerciseMediaDto', 'license', 'string'],
  ['ExerciseMediaDto', 'attribution', 'string'],
];

function expectNullableScalars(document: OpenAPIObject): void {
  for (const [schema, property, type] of NULLABLE_SCALARS) {
    const value = propertyOf(document, schema, property);
    expect({
      at: `${schema}.${property}`,
      type: value['type'],
      nullable: value['nullable'],
    }).toEqual({ at: `${schema}.${property}`, type, nullable: true });
    expect(value['items']).toBeUndefined();
  }
}

describe('OpenAPI document: nullable scalars (R-A5)', () => {
  it('writes the nullable scalars of the exercise and the media as type + nullable, not as arrays', async () => {
    const moduleRef = await Test.createTestingModule({ controllers: [ProbeController] }).compile();
    const app = moduleRef.createNestApplication({ logger: false });
    await app.init();
    try {
      const document = buildOpenApi(app);
      expectNullableScalars(document);
      // A real array keeps its type.
      expect(propertyOf(document, 'ExerciseDto', 'instructions')).toMatchObject({
        type: 'array',
        items: { type: 'string' },
      });
      expect(typeArraysOf(document)).toEqual([]);
    } finally {
      await app.close();
    }
  });

  it('the committed apps/api/openapi.json has the same fix (run `pnpm --filter @personallife/api openapi`)', () => {
    const file = path.resolve(__dirname, '..', '..', '..', 'openapi.json');
    const document = JSON.parse(readFileSync(file, 'utf8')) as OpenAPIObject;
    expectNullableScalars(document);
    expect(typeArraysOf(document)).toEqual([]);
  });
});
