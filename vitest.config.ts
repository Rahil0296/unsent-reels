import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Pure-logic modules only (per project policy: no UI tests in v1),
    // so the plain node environment suffices — no DOM emulation needed.
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
  resolve: {
    // Mirror tsconfig's "@/*" → "./src/*" path alias for the test runner.
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
});
