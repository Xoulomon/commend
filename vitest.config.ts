import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/**/*.test.ts', 'apps/**/*.test.ts'],
    globalSetup: 'packages/core/test/postgres.ts',
    maxWorkers: 4,
  },
});
