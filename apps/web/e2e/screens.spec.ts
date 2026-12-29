/** Every screen and state of PRD section 10 that this phase has: a picture at both sizes, and an
 * accessibility scan of each. Clay is the demo. Grass is the look-only site from stack.ts, whose
 * "mainnet" is the demo's contract on testnet, because nothing is on mainnet yet. */
import { readFileSync } from 'node:fs';
import { randomInt } from 'node:crypto';
import { join } from 'node:path';
import { connect as connectDb } from '@commend/core/db';
import { commands, depositRequests, repos, tips } from '@commend/core/schema';
import { people } from '@commend/fixtures/github';
import { expect, test, type Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { shoot } from './shoot.ts';
import { connect, installWallet, sampleKey, signIn, visit } from './wallet.ts';

const GRASS = 'http://localhost:3101';

const main = (page: Page) => page.getByRole('main');

test('clay, signed out', async ({ page }) => {
  await visit(page, '/testnet');
  await shoot(page, 'clay-home');
  await page.locator('.latest li').filter({ hasText: 'Paid' }).first().getByRole('link').click();
  await expect(main(page)).toContainText('Checked against the contract');
  await shoot(page, 'clay-receipt-paid');
  await visit(page, '/auth/demo');
  await shoot(page, 'clay-sign-in-demo');
  await visit(page, '/testnet/settings/sending');
  await shoot(page, 'clay-settings-signed-out');
  await visit(page, '/security');
  await expect(main(page).getByRole('heading', { name: 'What you must trust' })).toBeVisible();
  await expect(main(page)).not.toContainText('**');
  await shoot(page, 'clay-security');
  await visit(page, '/testnet/no-such-page');
  await shoot(page, 'clay-not-found');
});

test('the extension: installing, connecting without it, and the account page', async ({ page }) => {
  await visit(page, '/extension');
  await expect(main(page)).toContainText('works with the live site and not with this demo');
  await shoot(page, 'clay-extension');
  await visit(page, '/extension/connect');
  await expect(main(page)).toContainText('works with the live site and not with this demo');
  await shoot(page, 'clay-extension-connect-demo');
  // The second site isn't a demo, but it has no GitHub App to sign in with either.
  await visit(page, `${GRASS}/extension/connect`);
  await expect(main(page)).toContainText('Sign in first');
  await shoot(page, 'clay-extension-signed-out');
  await signIn(page, 'sam', '/testnet/settings/account');
  // Connected, as the extension would do it.
  const made = await page.evaluate(
    async () => (await fetch('/api/extension/token', { method: 'POST' })).status,
  );
  expect(made).toBe(200);
  await visit(page, '/testnet/settings/account');
  await expect(main(page)).toContainText('One connection');
  await shoot(page, 'clay-account-extension');
  await page.getByRole('button', { name: 'Disconnect all' }).click();
  await expect(page.getByRole('button', { name: 'Disconnect all' })).toBeHidden();
});

test('clay, tipping from a wallet', async ({ page }) => {
  const wallet = await installWallet(page, sampleKey('ada'));
  await signIn(page, 'ada', '/testnet/tip');
  await shoot(page, 'clay-tip-start');
  await page.getByLabel('A GitHub issue').fill('https://github.com/mina/secret/pull/1');
  await page.getByRole('button', { name: 'Find people' }).click();
  await expect(main(page)).toContainText("We can't see that thread.");
  await shoot(page, 'clay-tip-unknown-thread');
  await page.getByLabel('A GitHub issue').fill('https://github.com/mina/centre-court/pull/42');
  await page.getByRole('button', { name: 'Find people' }).click();
  await page.getByRole('radio', { name: /tunde/ }).check();
  await page.getByLabel('Amount').fill('5');
  await page.getByLabel('Note').fill('the careful fix');
  await page.getByRole('switch', { name: 'Hide my name' }).check();
  await page.getByRole('button', { name: 'Connect a wallet' }).click();
  await expect(page.getByRole('button', { name: /^Varial/ })).toBeVisible();
  await shoot(page, 'clay-wallet-choice');
  await page.getByRole('button', { name: /^Varial/ }).click();
  await shoot(page, 'clay-tip-ready');
  wallet.holds = wallet.declines = true;
  await page.getByRole('button', { name: 'Send 5 XLM' }).click();
  await expect(main(page)).toContainText('Waiting for your wallet');
  await shoot(page, 'clay-tip-signing');
  wallet.release();
  await expect(main(page)).toContainText('Nothing changed. You cancelled in your wallet.');
  await shoot(page, 'clay-tip-cancelled');
});

test('clay, sending limits', async ({ page }) => {
  const wallet = await installWallet(page, sampleKey('mina'));
  await signIn(page, 'mina', '/testnet/settings/sending');
  await shoot(page, 'clay-sending-not-connected');
  await connect(page);
  const xlm = page.getByRole('region', { name: 'XLM' });
  await expect(xlm.getByRole('button', { name: 'Revoke' })).toBeEnabled();
  await shoot(page, 'clay-sending-open');
  await xlm.getByRole('button', { name: 'Change limits' }).click();
  await xlm.getByLabel('Per tip', { exact: true }).fill('15');
  await xlm.getByRole('switch', { name: 'No daily cap' }).check();
  await shoot(page, 'clay-sending-change');
  const { passphrase } = wallet;
  wallet.passphrase = 'Some other network';
  await xlm.getByRole('button', { name: 'Sign new limits' }).click();
  await expect(xlm).toContainText('Your wallet is on another network');
  await shoot(page, 'clay-sending-wrong-network');
  wallet.passphrase = passphrase;
  wallet.holds = wallet.declines = true;
  await xlm.getByRole('button', { name: 'Sign new limits' }).click();
  await expect(xlm).toContainText('Waiting for your wallet');
  await shoot(page, 'clay-sending-signing');
  wallet.release();
  await expect(xlm).toContainText('Nothing changed. You cancelled in your wallet.');
  await shoot(page, 'clay-sending-cancelled');
  await xlm.getByRole('button', { name: 'Leave it as it is' }).click();
  await xlm.getByRole('button', { name: 'Revoke' }).click();
  await expect(page.getByRole('dialog')).toContainText('Stop Commend from sending XLM?');
  await shoot(page, 'clay-sending-revoke');
});

test('clay, repositories, account and practice', async ({ page }) => {
  await signIn(page, 'mina', '/testnet/settings/repositories');
  await shoot(page, 'clay-repositories');
  await page.getByLabel('Default currency').selectOption('USDC');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(main(page)).toContainText('Saved.');
  await shoot(page, 'clay-repositories-saved');
  await page.getByLabel('Default currency').selectOption('XLM');
  await page.getByRole('button', { name: 'Save' }).click();
  await visit(page, '/testnet/settings/account');
  await expect(main(page)).toContainText('Revoke your Tabs first');
  await shoot(page, 'clay-account-with-tabs');
  await visit(page, '/testnet/practice');
  await shoot(page, 'clay-practice');
  await page.getByLabel('Your comment').fill('hello');
  await page.getByRole('button', { name: 'Comment', exact: true }).click();
  await expect(main(page)).toContainText('Start a line with /tip');
  await shoot(page, 'clay-practice-not-a-command');
});

test('clay, receiving', async ({ page }) => {
  await signIn(page, 'tunde', '/testnet/settings/receiving');
  await expect(main(page)).toContainText('New tips go straight to your wallet');
  await shoot(page, 'clay-receiving-linked');
  await page.getByRole('button', { name: 'Change wallet' }).click();
  await shoot(page, 'clay-receiving-change');
});

test('grass', async ({ page }) => {
  await signIn(page, 'tunde', '/testnet/settings/account');
  await visit(page, `${GRASS}/mainnet`);
  await expect(main(page)).toContainText('No tips here yet.');
  await shoot(page, 'grass-home-empty');
  const db = connectDb(readFileSync(join(process.env.DEMO_DIR!, 'database-url'), 'utf8'));
  // The same tips again, as if they were on the other network. They are the contract's own.
  await db.execute(sql`
    with copied as (
      insert into commands (network, source, comment_id, command_index, repo_id, thread_number,
        target, tipper_user_id, currency, total, note)
      select 'mainnet', source, comment_id + 100000, command_index, repo_id, thread_number,
        target, tipper_user_id, currency, total, note
      from commands where network = 'testnet' and source = 'comment' and error_code is null
      returning id, comment_id, command_index)
    insert into tips (network, command_id, chain_tip_id, tipper_user_id, hidden,
      receiver_github_id, amount, reason, state, expires_at, usd_cents)
    select 'mainnet', copied.id, tips.chain_tip_id, tips.tipper_user_id, tips.hidden,
      tips.receiver_github_id, tips.amount, tips.reason, tips.state, tips.expires_at,
      tips.usd_cents
    from tips join commands on commands.id = tips.command_id
    join copied on copied.comment_id = commands.comment_id + 100000
      and copied.command_index = commands.command_index
    where tips.state in ('held', 'paid') on conflict do nothing`);
  // Two QR tips that no worker will touch: one to be paid, and one the contract won't take yet.
  const [repo] = await db.select().from(repos);
  const mainnet = { network: 'mainnet' as const };
  const [waiting, stuck] = await Promise.all(
    (['awaiting_deposit', 'submitting'] as const).map(async (state) => {
      const [command] = await db
        .insert(commands)
        .values({
          ...{ ...mainnet, source: 'qr', repoId: repo!.id, threadNumber: 42, target: '@tunde' },
          ...{ currency: 'USDC', total: 5_0000000n },
        })
        .returning();
      const [tip] = await db
        .insert(tips)
        .values({
          ...{ ...mainnet, commandId: command!.id, hidden: true, state, amount: 5_0000000n },
          ...{ receiverGithubId: people.tunde.id, reason: 'Opened #42' },
          errorCode: state === 'submitting' ? 'Paused' : null,
        })
        .returning();
      await db.insert(depositRequests).values({
        ...{ ...mainnet, tipId: tip!.id, memo: `${randomInt(10 ** 11, 10 ** 12)}` },
        ...{ expectedAmount: 5_0000000n, shownUntil: new Date(Date.now() + 3_600_000) },
      });
      return tip!.id;
    }),
  );
  await db.$client.end();

  await visit(page, `${GRASS}/testnet`);
  await page.getByRole('link', { name: 'Mainnet: real money' }).click();
  await expect(page.getByRole('dialog')).toContainText('Tips on mainnet use real money.');
  await shoot(page, 'switch-to-mainnet');
  await page.getByRole('button', { name: 'Switch to mainnet' }).click();
  await page.waitForURL('**/mainnet');
  await expect(page.locator('.ground[data-court=grass]')).toBeVisible();
  await expect(page.locator('.latest li').first()).toBeVisible();
  await shoot(page, 'grass-home');
  await page.locator('.latest li').filter({ hasText: 'Paid' }).first().getByRole('link').click();
  await expect(main(page)).toContainText('Mainnet: real money');
  await shoot(page, 'grass-receipt');
  for (const name of ['sending', 'receiving', 'repositories', 'account']) {
    await visit(page, `${GRASS}/mainnet/settings/${name}`);
    await shoot(page, `grass-${name}`);
  }
  await visit(page, `${GRASS}/mainnet/settings/sending`);
  await page.getByRole('button', { name: 'Open a Tab' }).first().click();
  await shoot(page, 'grass-sending-open-form');
  await visit(page, `${GRASS}/mainnet/tip`);
  await shoot(page, 'grass-tip-start');
  await visit(page, `${GRASS}/mainnet/tip/${waiting}`);
  await expect(main(page)).toContainText('Waiting for your payment');
  await shoot(page, 'grass-qr-waiting');
  await visit(page, `${GRASS}/mainnet/tip/${stuck}`);
  await expect(main(page)).toContainText("the contract won't take it yet");
  await shoot(page, 'grass-qr-not-taken-yet');
  await visit(page, `${GRASS}/mainnet/no-such-page`);
  await shoot(page, 'grass-not-found');
});

test('clay, when Stellar does not answer', async ({ page }) => {
  await signIn(page, 'mina', '/testnet/settings/account');
  await visit(page, `${GRASS}/testnet/settings/sending`);
  await expect(main(page)).toContainText("Stellar didn't answer");
  await shoot(page, 'clay-sending-no-answer');
  await visit(page, `${GRASS}/testnet/settings/receiving`);
  await expect(main(page)).toContainText("Stellar didn't answer");
  await shoot(page, 'clay-receiving-no-answer');
});
