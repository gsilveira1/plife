/**
 * R-A5: OpenAPI 3.0 types for the JSON Schemas that Zod 4 makes.
 *
 * Zod 4 `toJSONSchema` writes a nullable scalar without other keywords as `type: ["string", "null"]`
 * (JSON Schema 2020-12, OpenAPI 3.1). `nestjs-zod` 5.5 converts only the `anyOf` form to OpenAPI 3.0, and
 * `@nestjs/swagger` reads an array value of `type` as "array of". The document then said `string[]` for
 * `nameEn`, `caption`, and other nullable fields. OpenAPI 3.0 allows only one string in `type`, so this
 * transform writes:
 * - `type: [T, "null"]` as `type: T, nullable: true` (and adds `null` to an `enum`);
 * - `type: [T1, T2, ...]` as `anyOf: [{ type: T1 }, { type: T2 }, ...]` (plus `nullable: true` for "null").
 */

type JsonSchema = Record<string, unknown>;

/** The `$defs` map of the property metadata of `nestjs-zod` (its `DEFS_KEY`). */
const NESTJS_ZOD_DEFS_KEY = 'x-nestjs_zod-$defs';

/** Keywords whose value is one schema. */
const SCHEMA_KEYWORDS = ['items', 'additionalProperties', 'not', 'contains', 'propertyNames'];
/** Keywords whose value is a list of schemas. */
const SCHEMA_LIST_KEYWORDS = ['anyOf', 'oneOf', 'allOf', 'prefixItems', 'items'];
/** Keywords whose value is a map of name to schema. */
const SCHEMA_MAP_KEYWORDS = [
  'properties',
  'patternProperties',
  '$defs',
  'definitions',
  NESTJS_ZOD_DEFS_KEY,
];

function isSchema(value: unknown): value is JsonSchema {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** One schema node, without its children. */
function convertTypeArray(schema: JsonSchema): JsonSchema {
  const types = schema['type'];
  if (!Array.isArray(types)) return schema;
  const { type: _type, ...rest } = schema;
  const nullable = types.includes('null');
  const others = types.filter(
    (type): type is string => typeof type === 'string' && type !== 'null',
  );
  const out: JsonSchema = { ...rest };
  if (others.length === 1) {
    out['type'] = others[0];
  } else if (others.length > 1) {
    out['anyOf'] = others.map((type) => ({ type }));
  }
  if (nullable) {
    out['nullable'] = true;
    const values = out['enum'];
    if (Array.isArray(values) && !values.includes(null)) out['enum'] = [...values, null];
  }
  return out;
}

/** Returns a converted copy of `schema` and of all its sub-schemas. The input does not change. */
export function toOpenApi30Types(schema: JsonSchema): JsonSchema {
  const out = convertTypeArray({ ...schema });
  for (const keyword of SCHEMA_KEYWORDS) {
    const value = out[keyword];
    if (isSchema(value)) out[keyword] = toOpenApi30Types(value);
  }
  for (const keyword of SCHEMA_LIST_KEYWORDS) {
    const value = out[keyword];
    if (Array.isArray(value)) {
      out[keyword] = value.map((item: unknown) => (isSchema(item) ? toOpenApi30Types(item) : item));
    }
  }
  for (const keyword of SCHEMA_MAP_KEYWORDS) {
    const value = out[keyword];
    if (isSchema(value)) {
      out[keyword] = Object.fromEntries(
        Object.entries(value).map(([name, item]) => [
          name,
          isSchema(item) ? toOpenApi30Types(item) : item,
        ]),
      );
    }
  }
  return out;
}

/** The static method that `@nestjs/swagger` calls to read the properties of a DTO class. */
const METADATA_FACTORY = '_OPENAPI_METADATA_FACTORY';

type MetadataFactory = (this: unknown) => Record<string, JsonSchema>;

/**
 * Wraps the OpenAPI metadata factory of a `nestjs-zod` DTO class: each property schema goes through
 * `toOpenApi30Types` before `@nestjs/swagger` reads it. A top-level property that has no `type` after the
 * transform (a union of types) gets `type: ""`, the marker that `nestjs-zod` removes in
 * `cleanupOpenApiDoc`, so that Swagger does not guess a type from the TypeScript metadata.
 */
export function withOpenApi30Types<T extends object>(dto: T): T {
  const original = (dto as Record<string, unknown>)[METADATA_FACTORY];
  if (typeof original !== 'function') return dto;
  const factory = original as MetadataFactory;
  Object.defineProperty(dto, METADATA_FACTORY, {
    configurable: true,
    writable: true,
    value: function openApi30Metadata(this: unknown): Record<string, JsonSchema> {
      const properties = factory.call(this);
      return Object.fromEntries(
        Object.entries(properties).map(([name, property]) => {
          const converted = toOpenApi30Types(property);
          if (!('type' in converted)) converted['type'] = '';
          return [name, converted];
        }),
      );
    },
  });
  return dto;
}
