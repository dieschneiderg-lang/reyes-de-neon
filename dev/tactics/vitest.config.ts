/**
 * Config de Vitest SOLO para la galería de tácticas (dev/): comprueba que cada caso de
 * dev/tactics/cases.ts produce su táctica.  npx vitest run --config dev/tactics/vitest.config.ts
 */
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    root: new URL('../..', import.meta.url).pathname,
    include: ['dev/tactics/**/*.test.ts'],
    testTimeout: 60_000,
  },
});
