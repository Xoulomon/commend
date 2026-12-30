import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { connect } from '@commend/core/db';
import { expect, test } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { shoot } from './shoot.ts';
import { visit } from './wallet.ts';

// After every other test, because these break the throwaway database for a moment.
test('the board shows its frame while it loads', async ({ page }) => {
  const db = connect(readFileSync(join(process.env.DEMO_DIR!, 'database-url'), 'utf8'));
  await visit(page, '/testnet/tip');
  // Nobody can read the tips until this ends.
  await db.transaction(async (tx) => {
    await tx.execute(sql`lock table tips in access exclusive mode`);
    await page.getByRole('link', { name: 'Board' }).click();
    await expect(page.getByRole('region', { name: 'Board' })).toHaveAttribute('aria-busy', 'true');
    await shoot(page, 'testnet-home-loading');
  });
  const board = page.getByRole('region', { name: 'Board' });
  await expect(board).toHaveAttribute('aria-busy', 'false');
  await expect(board.getByRole('link', { name: 'tunde' })).toBeVisible();
  await db.$client.end();
});

test('the home page when the tips cannot be read', async ({ page }) => {
  const db = connect(readFileSync(join(process.env.DEMO_DIR!, 'database-url'), 'utf8'));
  await db.execute(sql`alter table tips rename to tips_gone`);
  try {
    await visit(page, '/testnet');
    await expect(page.getByRole('main')).toContainText(
      "The board didn't load. Your tips aren't affected.",
    );
    await shoot(page, 'testnet-home-no-tips-read');
  } finally {
    await db.execute(sql`alter table tips_gone rename to tips`);
    await db.$client.end();
  }
});
