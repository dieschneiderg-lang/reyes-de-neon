import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    testTimeout: 300_000, // las pruebas de propiedades juegan cientos de partidas: en máquinas lentas (CI) tardan
  },
});
