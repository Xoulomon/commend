import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from '@playwright/test';

// The tests read the sample accounts' keys from here, to play a wallet extension.
process.env.DEMO_DIR ??= mkdtempSync(join(tmpdir(), 'commend-demo-'));

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results',
  workers: 4,
  fullyParallel: true,
  // Testnet closes a ledger every five seconds, and some tests need a dozen.
  timeout: 240_000,
  expect: { timeout: 45_000 },
  reporter: 'list',
  use: {
    ...{ baseURL: 'http://localhost:3100', channel: 'chrome' },
    ...{ viewport: { width: 1280, height: 900 }, trace: 'retain-on-failure' },
  },
  projects: [
    { name: 'ready', testMatch: 'ready.setup.ts' },
    {
      name: 'journeys',
      testMatch: ['journeys.spec.ts', 'qr.spec.ts', 'board.spec.ts'],
      dependencies: ['ready'],
    },
    { name: 'screens', testMatch: 'screens.spec.ts', dependencies: ['journeys'] },
    { name: 'last', testMatch: 'last.spec.ts', fullyParallel: false, dependencies: ['screens'] },
  ],
  webServer: {
    command: 'node e2e/stack.ts',
    url: 'http://localhost:3100/testnet',
    reuseExistingServer: true,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 15_000 },
  },
});
