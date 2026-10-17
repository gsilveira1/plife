/// <reference types="vitest/config" />
import { getViteConfig } from 'astro/config';

// The Astro config gives Vitest the React integration, PostCSS, and the PWA virtual modules.
export default getViteConfig({
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    exclude: ['node_modules', 'dist', '.astro'],
    css: false,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/test/**', 'src/**/*.test.*', 'src/env.d.ts'],
    },
  },
});
