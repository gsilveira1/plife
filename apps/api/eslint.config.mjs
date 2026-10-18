import base from '@personallife/config/eslint';

export default [
  ...base,
  {
    files: ['**/*.ts'],
    languageOptions: {
      parserOptions: { emitDecoratorMetadata: true, experimentalDecorators: true },
    },
  },
  {
    // R-A5: the DTOs use `common/zod-dto.ts`, which gives OpenAPI 3.0 types to the Zod schemas.
    files: ['src/**/*.ts'],
    ignores: ['src/common/zod-dto.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'nestjs-zod',
              importNames: ['createZodDto'],
              message: 'Import createZodDto from src/common/zod-dto.ts (R-A5).',
            },
          ],
        },
      ],
    },
  },
];
