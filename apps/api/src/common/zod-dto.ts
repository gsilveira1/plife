import { createZodDto as createNestjsZodDto } from 'nestjs-zod';
import { withOpenApi30Types } from './openapi/openapi-nullable';

/**
 * The DTO factory of the API: `createZodDto` of `nestjs-zod`, plus OpenAPI 3.0 types for the document
 * (R-A5, see `withOpenApi30Types`). The validation does not change. Import `createZodDto` from this file,
 * not from `nestjs-zod` (an ESLint rule checks it).
 */
export const createZodDto: typeof createNestjsZodDto = (schema, options) =>
  withOpenApi30Types(createNestjsZodDto(schema, options));
