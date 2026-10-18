import { describe, expect, it } from 'vitest';
import { toOpenApi30Types } from './openapi-nullable';

describe('toOpenApi30Types (R-A5)', () => {
  it('turns a nullable scalar type array into type and nullable: true', () => {
    expect(toOpenApi30Types({ type: ['string', 'null'], default: null })).toEqual({
      type: 'string',
      nullable: true,
      default: null,
    });
    expect(toOpenApi30Types({ type: ['null', 'number'] })).toEqual({
      type: 'number',
      nullable: true,
    });
  });

  it('adds null to the enum of a nullable enum', () => {
    expect(toOpenApi30Types({ type: ['string', 'null'], enum: ['A', 'B'] })).toEqual({
      type: 'string',
      nullable: true,
      enum: ['A', 'B', null],
    });
  });

  it('turns a type array with more than one type into anyOf', () => {
    expect(toOpenApi30Types({ type: ['string', 'boolean', 'number'] })).toEqual({
      anyOf: [{ type: 'string' }, { type: 'boolean' }, { type: 'number' }],
    });
    expect(toOpenApi30Types({ type: ['string', 'number', 'null'] })).toEqual({
      anyOf: [{ type: 'string' }, { type: 'number' }],
      nullable: true,
    });
  });

  it('walks properties, items, combinators, additionalProperties, and $defs', () => {
    const schema = {
      type: 'object',
      properties: {
        list: {
          type: 'array',
          items: { type: 'object', properties: { note: { type: ['string', 'null'] } } },
        },
        choice: { oneOf: [{ type: ['integer', 'null'] }, { $ref: '#/$defs/X' }] },
        both: { allOf: [{ type: ['boolean', 'null'] }] },
        some: { anyOf: [{ type: ['string', 'null'] }] },
        map: { type: 'object', additionalProperties: { type: ['number', 'null'] } },
      },
      $defs: { X: { type: 'object', properties: { y: { type: ['string', 'null'] } } } },
    };
    expect(toOpenApi30Types(schema)).toEqual({
      type: 'object',
      properties: {
        list: {
          type: 'array',
          items: { type: 'object', properties: { note: { type: 'string', nullable: true } } },
        },
        choice: { oneOf: [{ type: 'integer', nullable: true }, { $ref: '#/$defs/X' }] },
        both: { allOf: [{ type: 'boolean', nullable: true }] },
        some: { anyOf: [{ type: 'string', nullable: true }] },
        map: { type: 'object', additionalProperties: { type: 'number', nullable: true } },
      },
      $defs: { X: { type: 'object', properties: { y: { type: 'string', nullable: true } } } },
    });
  });

  it('does not change the input and keeps a schema without a type array', () => {
    const input = { type: 'object', properties: { a: { type: ['string', 'null'] } } };
    const copy = structuredClone(input);
    toOpenApi30Types(input);
    expect(input).toEqual(copy);
    expect(toOpenApi30Types({ type: 'string', format: 'uuid' })).toEqual({
      type: 'string',
      format: 'uuid',
    });
  });
});
