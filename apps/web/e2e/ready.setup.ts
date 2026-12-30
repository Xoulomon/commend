import { expect, test } from '@playwright/test';
import { shoot } from './shoot.ts';
import { visit } from './wallet.ts';

test('the demo has a contract, open Tabs and its first tips', async ({ page }) => {
  await page.goto('/testnet');
  // Only when the demo has just been started.
  if (await page.getByText('The demo is setting itself up').isVisible()) {
    await shoot(page, 'testnet-home-setting-up');
  }
  await expect(async () => {
    await page.goto('/testnet');
    await expect(page.getByRole('main')).not.toContainText('setting itself up', { timeout: 500 });
    await expect(page.locator('.latest li')).toHaveCount(5, { timeout: 500 });
    await expect(page.locator('section.latest')).not.toContainText('On its way', { timeout: 500 });
  }).toPass({ timeout: 180_000, intervals: [2000] });

  await test.step('one more waits for Kofi, in the other currency', async () => {
    await visit(page, '/testnet/practice');
    await page.getByLabel('Your comment').fill('/tip @kofi 2 TUSD for asking first');
    await page.getByRole('button', { name: 'Comment', exact: true }).click();
    await expect(page.locator('.reply')).toContainText('@mina tipped @kofi 2 TUSD');
  });
});
