/** Every screen and state of PRD section 10 that this phase has: a picture at both sizes, and an
 * accessibility scan of each. Testnet is the demo. Mainnet is the look-only site from stack.ts, whose
 * "mainnet" is the demo's contract on testnet, so that no test can touch real money. */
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

const MAINNET_LOOK = 'http://localhost:3101';

const main = (page: Page) => page.getByRole('main');

test('the welcome story', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator('canvas.isReady')).toBeVisible();
  const line = page.locator('#one-line');
  await line.getByLabel('Amount').fill('12');
  await expect(line.getByRole('alert')).toContainText('over your limit of 10 USDC');
  await expect(line.getByRole('button', { name: 'Comment' })).toBeDisabled();
  await line.getByLabel('Amount').fill('7');
  await line.getByLabel('Who, by GitHub name').fill('ada');
  await line.getByRole('button', { name: 'Comment' }).click();
  await expect(line.getByRole('status')).toContainText('@mina tipped @ada 7 USDC');
  await page.getByRole('button', { name: "Add @ada's wallet" }).click();
  await expect(page.locator('#the-jar').getByRole('status')).toHaveText('Paid.');
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await shoot(page, 'welcome');
});

test('the welcome story without WebGL', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Take a listed issue' }).click();
  await expect(page.locator('#bounties').getByRole('status')).toHaveText('6 left on the wall');
  await expect(page.locator('canvas.isReady')).toHaveCount(0);
});

test('testnet, signed out', async ({ page }) => {
  await visit(page, '/testnet');
  await shoot(page, 'testnet-home');
  await page.locator('.latest li').filter({ hasText: 'Paid' }).first().getByRole('link').click();
  await expect(main(page)).toContainText('Checked against the contract');
  await shoot(page, 'testnet-receipt-paid');
  await visit(page, '/auth/demo');
  await shoot(page, 'testnet-sign-in-demo');
  await visit(page, '/testnet/settings/sending');
  await shoot(page, 'testnet-settings-signed-out');
  await visit(page, '/security');
  await expect(main(page).getByRole('heading', { name: 'What you must trust' })).toBeVisible();
  await expect(
    main(page).getByRole('rowheader', { name: 'A refund address you typed' }),
  ).toBeVisible();
  await expect(main(page)).not.toContainText('**');
  await shoot(page, 'testnet-security');
  await visit(page, '/testnet/no-such-page');
  await shoot(page, 'testnet-not-found');
});

test('the extension: installing, connecting without it, and the account page', async ({ page }) => {
  await visit(page, '/extension');
  await expect(main(page)).toContainText('works with the live site and not with this demo');
  await shoot(page, 'testnet-extension');
  await visit(page, '/extension/connect');
  await expect(main(page)).toContainText('works with the live site and not with this demo');
  await shoot(page, 'testnet-extension-connect-demo');
  // The second site isn't a demo, but it has no GitHub App to sign in with either.
  await visit(page, `${MAINNET_LOOK}/extension/connect`);
  await expect(main(page)).toContainText('Sign in first');
  await shoot(page, 'testnet-extension-signed-out');
  await signIn(page, 'sam', '/testnet/settings/account');
  // Connected, as the extension would do it.
  const made = await page.evaluate(
    async () => (await fetch('/api/extension/token', { method: 'POST' })).status,
  );
  expect(made).toBe(200);
  await visit(page, '/testnet/settings/account');
  await expect(main(page)).toContainText('One connection');
  await shoot(page, 'testnet-account-extension');
  await page.getByRole('button', { name: 'Disconnect all' }).click();
  await expect(page.getByRole('button', { name: 'Disconnect all' })).toBeHidden();
});

test('testnet, tipping from a wallet', async ({ page }) => {
  const wallet = await installWallet(page, sampleKey('ada'));
  await signIn(page, 'ada', '/testnet/tip');
  await shoot(page, 'testnet-tip-start');
  await page.getByLabel('A GitHub issue').fill('https://github.com/mina/secret/pull/1');
  await page.getByRole('button', { name: 'Find people' }).click();
  await expect(main(page)).toContainText("We can't see that thread.");
  await shoot(page, 'testnet-tip-unknown-thread');
  await page.getByLabel('A GitHub issue').fill('https://github.com/mina/centre-court/pull/42');
  await page.getByRole('button', { name: 'Find people' }).click();
  await page.getByRole('radio', { name: /tunde/ }).check();
  await page.getByLabel('Amount').fill('5');
  await page.getByLabel('Note').fill('the careful fix');
  await page.getByRole('switch', { name: 'Hide my name' }).check();
  await page.getByRole('radio', { name: /^Connected wallet/ }).check();
  await page.getByRole('button', { name: 'Connect a wallet' }).click();
  await expect(page.getByRole('button', { name: /^Varial/ })).toBeVisible();
  await shoot(page, 'testnet-wallet-choice');
  await page.getByRole('button', { name: /^Varial/ }).click();
  await shoot(page, 'testnet-tip-ready');
  wallet.holds = wallet.declines = true;
  await page.getByRole('button', { name: 'Send 5 XLM' }).click();
  await expect(main(page)).toContainText('Waiting for your wallet');
  await shoot(page, 'testnet-tip-signing');
  wallet.release();
  await expect(main(page)).toContainText('Nothing changed. You cancelled in your wallet.');
  await shoot(page, 'testnet-tip-cancelled');
});

test('testnet, sending limits', async ({ page }) => {
  const wallet = await installWallet(page, sampleKey('mina'));
  await signIn(page, 'mina', '/testnet/settings/sending');
  await shoot(page, 'testnet-sending-not-connected');
  await connect(page);
  const xlm = page.getByRole('region', { name: 'XLM' });
  await expect(xlm.getByRole('button', { name: 'Revoke' })).toBeEnabled();
  await shoot(page, 'testnet-sending-open');
  await xlm.getByRole('button', { name: 'Change limits' }).click();
  await xlm.getByLabel('Per tip', { exact: true }).fill('15');
  await xlm.getByRole('switch', { name: 'No daily cap' }).check();
  await shoot(page, 'testnet-sending-change');
  const { passphrase } = wallet;
  wallet.passphrase = 'Some other network';
  await xlm.getByRole('button', { name: 'Sign new limits' }).click();
  await expect(xlm).toContainText('Your wallet is on another network');
  await shoot(page, 'testnet-sending-wrong-network');
  wallet.passphrase = passphrase;
  wallet.holds = wallet.declines = true;
  await xlm.getByRole('button', { name: 'Sign new limits' }).click();
  await expect(xlm).toContainText('Waiting for your wallet');
  await shoot(page, 'testnet-sending-signing');
  wallet.release();
  await expect(xlm).toContainText('Nothing changed. You cancelled in your wallet.');
  await shoot(page, 'testnet-sending-cancelled');
  await xlm.getByRole('button', { name: 'Leave it as it is' }).click();
  await xlm.getByRole('button', { name: 'Revoke' }).click();
  await expect(page.getByRole('dialog')).toContainText('Stop Commend from sending XLM?');
  await shoot(page, 'testnet-sending-revoke');
});

test('testnet, repositories, account and practice', async ({ page }) => {
  await signIn(page, 'mina', '/testnet/settings/repositories');
  await shoot(page, 'testnet-repositories');
  await page.getByLabel('Default currency').selectOption('USDC');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(main(page)).toContainText('Saved.');
  await shoot(page, 'testnet-repositories-saved');
  await page.getByLabel('Default currency').selectOption('XLM');
  await page.getByRole('button', { name: 'Save' }).click();
  await visit(page, '/testnet/settings/account');
  await expect(main(page)).toContainText('Revoke your Tabs first');
  await shoot(page, 'testnet-account-with-tabs');
  await visit(page, '/testnet/practice');
  await shoot(page, 'testnet-practice');
  await page.getByLabel('Your comment').fill('hello');
  await page.getByRole('button', { name: 'Comment', exact: true }).click();
  await expect(main(page)).toContainText('Start a line with /tip');
  await shoot(page, 'testnet-practice-not-a-command');
});

test('testnet, receiving', async ({ page }) => {
  await signIn(page, 'tunde', '/testnet/settings/receiving');
  await expect(main(page)).toContainText('New tips go straight to your wallet');
  await shoot(page, 'testnet-receiving-linked');
  await page.getByRole('button', { name: 'Change wallet' }).click();
  await shoot(page, 'testnet-receiving-change');
});

test('mainnet', async ({ page }) => {
  await signIn(page, 'tunde', '/testnet/settings/account');
  await visit(page, `${MAINNET_LOOK}/mainnet`);
  await expect(main(page)).toContainText('No tips here yet.');
  await shoot(page, 'mainnet-home-empty');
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

  await visit(page, `${MAINNET_LOOK}/testnet`);
  await page.getByRole('link', { name: 'Mainnet: real money' }).click();
  await expect(page.getByRole('dialog')).toContainText('Tips on mainnet use real money.');
  await shoot(page, 'switch-to-mainnet');
  await page.getByRole('button', { name: 'Switch to mainnet' }).click();
  await page.waitForURL('**/mainnet');
  await expect(page.locator('.ground[data-network=mainnet]')).toBeVisible();
  await expect(page.locator('.latest li').first()).toBeVisible();
  await shoot(page, 'mainnet-home');
  await page.locator('.latest li').filter({ hasText: 'Paid' }).first().getByRole('link').click();
  await expect(main(page)).toContainText('Mainnet: real money');
  await shoot(page, 'mainnet-receipt');
  for (const name of ['sending', 'receiving', 'repositories', 'account']) {
    await visit(page, `${MAINNET_LOOK}/mainnet/settings/${name}`);
    await shoot(page, `mainnet-${name}`);
  }
  await visit(page, `${MAINNET_LOOK}/mainnet/settings/sending`);
  await page.getByRole('button', { name: 'Open a Tab' }).first().click();
  await shoot(page, 'mainnet-sending-open-form');
  await visit(page, `${MAINNET_LOOK}/mainnet/tip`);
  await shoot(page, 'mainnet-tip-start');
  await visit(page, `${MAINNET_LOOK}/mainnet/tip/${waiting}`);
  await expect(main(page)).toContainText('Waiting for your payment');
  await shoot(page, 'mainnet-qr-waiting');
  await visit(page, `${MAINNET_LOOK}/mainnet/tip/${stuck}`);
  await expect(main(page)).toContainText("the contract won't take it yet");
  await shoot(page, 'mainnet-qr-not-taken-yet');
  await visit(page, `${MAINNET_LOOK}/mainnet/no-such-page`);
  await shoot(page, 'mainnet-not-found');
});

test('testnet, when Stellar does not answer', async ({ page }) => {
  await signIn(page, 'mina', '/testnet/settings/account');
  await visit(page, `${MAINNET_LOOK}/testnet/settings/sending`);
  await expect(main(page)).toContainText("Stellar didn't answer");
  await shoot(page, 'testnet-sending-no-answer');
  await visit(page, `${MAINNET_LOOK}/testnet/settings/receiving`);
  await expect(main(page)).toContainText("Stellar didn't answer");
  await shoot(page, 'testnet-receiving-no-answer');
});
