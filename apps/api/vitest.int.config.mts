import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

/** Integration tests: one PostgreSQL container (Testcontainers) and one database for each test file. */
export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    include: ['test/int/**/*.int.spec.ts'],
    globalSetup: ['test/int/global-setup.ts'],
    environment: 'node',
    testTimeout: 60_000,
    hookTimeout: 180_000,
    fileParallelism: true,
  },
});
