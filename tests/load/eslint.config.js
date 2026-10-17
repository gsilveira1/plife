import base from '@personallife/config/eslint';

// The k6 scripts (*.js at the root and lib/) run inside k6, not Node. Only bin/ is linted.
export default [...base, { files: ['bin/**/*.mjs'], rules: { 'no-console': 'off' } }];
