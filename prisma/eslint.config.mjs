import base from '@personallife/config/eslint';

export default [...base, { ignores: ['seeds/.cache/**', 'generated/**'] }];
