import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { connect as connectDb } from '@commend/core/db';
import { tips } from '@commend/core/schema';
import { expect, test, type Page } from '@playwright/test';
import { eq } from 'drizzle-orm';
import { ask, newPayer, payLink } from './phone.ts';
import { shoot } from './shoot.ts';
import { newTab, signIn, visit } from './wallet.ts';

const board = (page: Page) => page.getByRole('region', { name: 'Board' });
const line = (page: Page, name: string) =>
  board(page)
    .getByRole('listitem')
    .filter({ has: page.getByRole('link', { name, exact: true }) });
/** A figure as a screen reader hears it. */
const figure = (page: Page, name: string, kind: string) =>
  line(page, name).locator(`.others .${kind} .unseen`);

test('a tip lands on the board by itself: its slip slides in and the changed digits flip', async ({
  page,
  browser,
}) => {
  await visit(page, '/testnet?period=7d');
  const before = Number(await figure(page, 'tunde', 'tips').innerText());
  let isReloaded = false;
  page.on('load', () => (isReloaded = true));
  // Everything that flips from now on, because a flip is over in a second.
  await page.evaluate(() => {
    const seen = ((window as unknown as { flips: string[] }).flips = []) as string[];
    new MutationObserver((changes) => {
      for (const { addedNodes } of changes)
        for (const node of addedNodes)
          if (node instanceof Element && node.matches('.tile.flips'))
            seen.push(node.closest('li')?.querySelector('b')?.textContent ?? '');
    }).observe(document.querySelector('.board')!, { subtree: true, childList: true });
  });

  // Someone who asked for less motion sees the digits change at once, underlined for a moment.
  const calm = await (await browser.newContext({ reducedMotion: 'reduce' })).newPage();
  await visit(calm, '/testnet?period=7d');
  const underlined = calm.waitForFunction(() => {
    const tile = document.querySelector('.board .tile.flips');
    if (!tile) return false;
    const flap = getComputedStyle(tile.querySelector('i')!).display;
    return flap === 'none' && getComputedStyle(tile).boxShadow.includes('rgb(253, 218, 36)');
  });

  // From a guest, so that nobody's hourly number of comments is used up.
  const other = await (await browser.newContext()).newPage();
  const [payer, show] = await Promise.all([newPayer(), ask(other, 'tunde', '1')]);
  await payLink(payer, (await show()).link);

  await expect
    .poll(async () => Number(await figure(page, 'tunde', 'tips').innerText()))
    .toBeGreaterThan(before);
  await expect(page.locator('.latest .arriving').first()).toContainText('to @tunde');
  const flips = await page.evaluate(() => (window as unknown as { flips: string[] }).flips);
  expect(flips).toContain('tunde');
  expect(isReloaded).toBe(false);
  await underlined;
  await calm.context().close();
  await other.context().close();
});

test('a view of the board is an address, and a search keeps the ranks', async ({ page }) => {
  await visit(page, '/testnet?board=repositories');
  await expect(line(page, 'mina/centre-court')).toBeVisible();
  await board(page).getByRole('link', { name: 'Received' }).click();
  await expect(line(page, 'tunde')).toBeVisible();
  await page.getByLabel('Period').selectOption('All time');
  await page.getByLabel('Ranked by').selectOption('Value');
  await page.getByLabel('Currency').selectOption('XLM');
  await page.getByLabel('Search').pressSequentially('kof');
  await page.waitForURL('**/testnet?period=all&sort=value&currency=XLM&search=kof');
  await expect(board(page).getByRole('listitem')).toHaveCount(1);
  await expect(page.getByLabel('Search')).toBeFocused();
  const rank = (await line(page, 'kofi').locator('.rank').textContent())!;
  expect(rank).not.toBe('Rank 1');
  await page.reload();
  await expect(line(page, 'kofi').locator('.rank')).toHaveText(rank);
  await expect(page.getByLabel('Search')).toHaveValue('kof');
  await page.getByLabel('Search').fill('nobody at all');
  await expect(board(page)).toContainText('Nothing matches these filters.');
  await shoot(page, 'testnet-board-no-match');
  await board(page).getByRole('link', { name: 'Clear the filters' }).click();
  await expect(line(page, 'tunde')).toBeVisible();
  await shoot(page, 'testnet-board-received');
});

test('every figure ends exactly under its heading', async ({ page }) => {
  await visit(page, '/testnet');
  for (const width of [768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const [headings, ...lines] = await board(page).evaluate((element) => {
      const ends = (parent: Element, what: string) =>
        [...parent.querySelectorAll(what)]
          .map((each) => Math.round(each.getBoundingClientRect().right * 10) / 10)
          .sort((a, b) => a - b);
      return [
        ends(element, '.headings span'),
        ...[...element.querySelectorAll('ol > li')].map((line) => ends(line, '.tiles')),
      ];
    });
    expect(headings).toHaveLength(4);
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) expect(line).toEqual(headings);
  }
});

test('my repos asks for sign-in, and then lists what this person runs', async ({ page }) => {
  await visit(page, '/testnet?board=mine');
  await expect(board(page)).toContainText('Sign in to see the repositories you run.');
  await signIn(page, 'mina', '/testnet?board=mine');
  await line(page, 'mina/centre-court').getByRole('link').click();
  await page.waitForURL('**/testnet/settings/repositories');
  await signIn(page, 'tunde', '/testnet?board=mine');
  await expect(board(page)).toContainText("You don't run any public repositories");
});

test('repository and person pages', async ({ page }) => {
  await visit(page, '/testnet?board=repositories');
  await line(page, 'mina/centre-court').getByRole('link').click();
  await page.waitForURL('**/testnet/r/mina/centre-court');
  const badge = page.getByRole('img', { name: 'Badge for mina/centre-court' });
  await expect(badge).toBeVisible();
  expect(await badge.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(
    100,
  );
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByRole('button', { name: 'Copy Markdown' }).click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(
      '[![Tips on Commend](http://localhost:3100/badge/testnet/mina/centre-court.svg)](http://localhost:3100/testnet/r/mina/centre-court)',
    );
  await shoot(page, 'testnet-repository');
  const tipHere = await newTab(page, 'Tip someone here');
  await expect(tipHere.getByRole('radio', { name: /tunde/ })).toBeVisible();

  await visit(page, '/testnet/u/Tunde');
  await expect(page.getByRole('region', { name: 'Received, all time' })).toBeVisible();
  await shoot(page, 'testnet-person');
  const tipTunde = await newTab(page, 'Tip @tunde');
  await expect(tipTunde.getByRole('radio', { name: /tunde/ })).toBeChecked();
});

test('a tip without a price is explained, and still counts', async ({ page }) => {
  const db = connectDb(readFileSync(join(process.env.DEMO_DIR!, 'database-url'), 'utf8'));
  const [tip] = await db.select().from(tips).where(eq(tips.state, 'held')).limit(1);
  await db.update(tips).set({ usdCents: null }).where(eq(tips.id, tip!.id));
  await visit(page, '/testnet?period=all');
  await expect(page.getByRole('main')).toContainText('no price was available at the time');
  await db.update(tips).set({ usdCents: tip!.usdCents }).where(eq(tips.id, tip!.id));
  await db.$client.end();
});
