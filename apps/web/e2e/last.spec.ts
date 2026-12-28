import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { connect } from '@commend/core/db';
import { expect, test } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { shoot } from './shoot.ts';
import { visit } from './wallet.ts';

// After every other test, because it breaks the throwaway database for a moment.
test('the home page when the latest tips cannot be read', async ({ page }) => {
  const db = connect(readFileSync(join(process.env.DEMO_DIR!, 'database-url'), 'utf8'));
  await db.execute(sql`alter table tips rename to tips_gone`);
  try {
    await visit(page, '/testnet');
    await expect(page.getByRole('main')).toContainText("Your tips aren't affected.");
    await shoot(page, 'clay-home-no-tips-read');
  } finally {
    await db.execute(sql`alter table tips_gone rename to tips`);
    await db.$client.end();
  }
});
