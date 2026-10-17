import base from '@personallife/config/eslint';

export default [...base, { files: ['bin/**/*.mjs'], rules: { 'no-console': 'off' } }];
