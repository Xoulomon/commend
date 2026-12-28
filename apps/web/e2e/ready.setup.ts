import { expect, test } from '@playwright/test';

test('the demo has a contract, open Tabs and its first tips', async ({ page }) => {
  await expect(async () => {
    await page.goto('/testnet');
    await expect(page.getByRole('main')).not.toContainText('setting itself up', { timeout: 500 });
    await expect(page.locator('.latest li')).toHaveCount(5, { timeout: 500 });
    await expect(page.locator('.latest')).not.toContainText('On its way', { timeout: 500 });
  }).toPass({ timeout: 230_000, intervals: [2000] });
});
