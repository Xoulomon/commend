import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from '@commend/core/config';
import { openChains } from '@commend/core/chain';
import { connect as connectDb } from '@commend/core/db';
import { readDemo } from '@commend/core/demo';
import { submissions } from '@commend/core/schema';
import { people } from '@commend/fixtures/github';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { Keypair } from '@stellar/stellar-sdk';
import { eq } from 'drizzle-orm';
import { openTestnet } from '../../worker/testnet.ts';
import { shoot } from './shoot.ts';
import {
  connect,
  installWallet,
  newTab,
  sampleKey,
  signIn,
  visit,
  type TestWallet,
} from './wallet.ts';

/** Real people read these: every hash can be looked up on testnet. */
function logHashes(page: Page, who: string) {
  let step = '';
  page.on('response', async (response) => {
    if (!response.url().endsWith('/transactions') || !response.ok()) return;
    const { status, txHash } = await response.json();
    console.log(`${who}, ${step}: ${status} ${txHash}`);
  });
  return (name: string) => (step = name);
}

const chain = () => {
  const { env } = readDemo(process.env)!;
  const { networks } = loadConfig({ ...env, DATABASE_URL: '-', APP_URL: '-' });
  return openChains(networks, env)[0]!;
};

/** Writes a comment on the practice thread, and waits for the bot to mention it. */
async function comment(page: Page, body: string, reply: string | RegExp) {
  await visit(page, '/testnet/practice');
  await page.getByLabel('Your comment').fill(body);
  await page.getByRole('button', { name: 'Comment', exact: true }).click();
  const line = page.locator('.reply li').filter({ hasText: reply }).first();
  await expect(line).toBeVisible();
  console.log(`  ${body} -> ${(await line.innerText()).replace(/\s+/g, ' ')}`);
  return line;
}

const panel = (page: Page, currency: string) => page.getByRole('region', { name: currency });
const row = (section: Locator, name: string) =>
  section.locator('dl > div').filter({ has: section.page().getByText(name, { exact: true }) });

/** Opens the form, fills it in and signs. Returns what the comparison showed. */
async function changeLimits(section: Locator, fill: (form: Locator) => Promise<void>) {
  await section.getByRole('button', { name: 'Change limits' }).click();
  await fill(section.locator('form'));
  const before = (await section.locator('table').innerText()).replace(/\s+/g, ' ');
  await section.getByRole('button', { name: 'Sign new limits' }).click();
  await expect(section.locator('form')).toHaveCount(0);
  return before;
}

test('A: Sam opens a Tab with one signature, then tips from a comment', async ({ page }) => {
  const step = logHashes(page, 'Sam');
  const wallet = await installWallet(page, sampleKey('sam'));
  await signIn(page, 'sam', '/testnet/settings/sending');
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByRole('link', { name: 'Settings' })).toBeVisible();
  await connect(page);

  const xlm = panel(page, 'XLM');
  await xlm.getByRole('button', { name: 'Open a Tab' }).click();
  await xlm.getByLabel('Budget, XLM').fill('100');
  await xlm.getByLabel('Per tip', { exact: true }).fill('10');
  await xlm.getByLabel('Per day', { exact: true }).fill('30');

  await test.step('on the wrong network nothing is signed', async () => {
    const testnet = wallet.passphrase;
    wallet.passphrase = 'Some other network';
    await xlm.getByRole('button', { name: 'Open the Tab' }).click();
    await expect(xlm.getByRole('alert')).toContainText('Your wallet is on another network');
    expect(wallet.signatures).toBe(0);
    wallet.passphrase = testnet;
  });
  await test.step('cancelling in the wallet changes nothing', async () => {
    wallet.declines = true;
    await xlm.getByRole('button', { name: 'Open the Tab' }).click();
    await expect(xlm).toContainText('Nothing changed. You cancelled in your wallet.');
    wallet.declines = false;
  });

  step('open a Tab');
  wallet.signatures = 0;
  await xlm.getByRole('button', { name: 'Open the Tab' }).click();
  await expect(row(xlm, 'Per tip')).toContainText('10');
  expect(wallet.signatures).toBe(1);
  await expect(xlm).toContainText('of 100 XLM');
  await shoot(page, 'testnet-sending-just-opened');
  const { token } = chain().network.currencies.find(({ code }) => code === 'XLM')!;
  const tab = await chain().getTab(sampleKey('sam').publicKey(), token);
  expect(tab).toMatchObject({
    remaining: 100_0000000n,
    perTipCap: 10_0000000n,
    dailyCap: 30_0000000n,
  });

  const line = await comment(
    page,
    '/tip @ada 5 XLM for the careful review',
    /@sam tipped @ada 5 XLM for "the careful review"\. Paid\./,
  );
  await expect(page.locator('.comment').filter({ hasText: 'careful review' })).toContainText(
    'Sent',
  );
  const receipt = await newTab(page, 'Receipt', line);
  await expect(receipt.getByRole('main')).toContainText('Checked against the contract just now');
  await expect(receipt.getByRole('main')).toContainText('@sam');
  await expect(receipt.getByRole('link', { name: 'See it on Stellar' })).toBeVisible();
  await receipt.close();

  await test.step('Sam tips once more, straight from the wallet and without a name', async () => {
    step('tip from the wallet');
    await visit(page, '/testnet/tip?thread=https://github.com/mina/centre-court/pull/42&to=tunde');
    await expect(page.getByRole('radio', { name: /tunde/ })).toBeChecked();
    await page.getByLabel('Amount').fill('2.5');
    await page.getByRole('switch', { name: 'Hide my name' }).check();
    await expect(page.getByRole('main')).toContainText('wallet address may still be traced');
    // The code comes first when the name is hidden. A wallet has to be chosen, and says what it shows.
    await expect(page.getByRole('radio', { name: /^QR code/ })).toBeChecked();
    await page.getByRole('radio', { name: /^Connected wallet/ }).check();
    await expect(page.getByRole('main')).toContainText('will stand beside this tip');
    wallet.signatures = 0;
    await page.getByRole('button', { name: 'Send 2.5 XLM' }).click();
    await page.waitForURL(/\/testnet\/tip\/[\da-f-]{36}$/);
    await expect(page.getByRole('main')).toContainText('Checked against the contract just now');
    await expect(page.getByRole('main')).toContainText('Anonymous');
    await expect(page.getByRole('main')).toContainText('Paid');
    expect(wallet.signatures).toBe(1);
    await shoot(page, 'testnet-receipt-hidden-name');
  });

  await test.step('signing out ends the session', async () => {
    await visit(page, '/testnet/settings/account');
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(
      page.getByRole('link', { name: 'Sign in with GitHub', exact: true }),
    ).toBeVisible();
    expect((await page.request.get('/api/testnet/tabs')).status()).toBe(401);
  });

  await test.step('Sam can delete the account, but only once no Tab is open', async () => {
    await signIn(page, 'sam', '/testnet/settings/account');
    await expect(page.getByRole('main')).toContainText('Revoke your Tabs first (XLM on testnet).');
    const headers = { origin: new URL(page.url()).origin };
    expect((await page.request.delete('/api/me', { headers })).status()).toBe(409);
    step('revoke');
    await visit(page, '/testnet/settings/sending');
    await connect(page);
    await xlm.getByRole('button', { name: 'Revoke' }).click();
    await page.getByRole('button', { name: 'Revoke XLM' }).click();
    await expect(xlm).toContainText('Revoked.');
    await visit(page, '/testnet/settings/account');
    await page.getByRole('button', { name: 'Delete my account' }).click();
    const dialog = page.getByRole('dialog');
    await shoot(page, 'testnet-account-delete');
    await dialog.getByRole('button', { name: 'Delete my account' }).click();
    await page.waitForURL('**/testnet', { waitUntil: 'networkidle' });
    await expect(
      page.getByRole('link', { name: 'Sign in with GitHub', exact: true }),
    ).toBeVisible();
    const slip = page
      .locator('.latest li')
      .filter({ hasText: '5 XLM' })
      .filter({ hasText: '@ada' });
    await expect(slip.first()).toContainText('Deleted user');
    await expect(page.getByRole('main')).not.toContainText('@sam');
  });
});

test('Ada switches to a new wallet at once', async ({ page }) => {
  const step = logHashes(page, 'Ada');
  const [old, fresh] = [sampleKey('ada'), Keypair.random()];
  await openTestnet(chain().network).fund(fresh.publicKey());
  const wallet = await installWallet(page, fresh);
  await signIn(page, 'ada', '/testnet/settings/receiving');
  await page.getByRole('button', { name: 'Change wallet' }).click();
  await connect(page, 'Connect the new wallet');
  await page.getByRole('button', { name: 'Switch now' }).click();
  await expect(page.getByRole('main')).toContainText('The new wallet agreed.');
  await shoot(page, 'testnet-receiving-new-wallet-agreed');
  wallet.key = old;
  step('change wallet');
  await connect(page, 'Sign with the old wallet');
  await expect(page.getByRole('main')).toContainText('Switched to your new wallet.');
  await expect(page.getByRole('main')).toContainText(fresh.publicKey());
  expect((await chain().getWallet(people.ada.id))?.address).toBe(fresh.publicKey());
});

test('B: Kofi claims into an account that did not exist', async ({ page }) => {
  const step = logHashes(page, 'Kofi');
  const kofi = sampleKey('kofi');
  const wallet = await installWallet(page, kofi);
  await signIn(page, 'kofi', '/testnet/settings/receiving');
  await expect(page.getByRole('main')).toContainText('3 tips are waiting for you.');
  expect(await chain().getHoldings(kofi.publicKey())).toBeNull();
  await shoot(page, 'testnet-receiving-waiting');
  await page.locator('.tips li').first().getByRole('link').click();
  await expect(page.getByRole('main')).toContainText('Waiting for you.');
  await shoot(page, 'testnet-receipt-waiting');
  const adding = await newTab(page, 'Add a wallet to claim it');
  await expect(adding.getByRole('main')).toContainText('3 tips are waiting for you.');
  await adding.close();
  const receipt = await page.context().newPage();
  await visit(receipt, page.url());
  await expect(receipt.getByRole('main')).toContainText('Waiting for you.');
  await visit(page, '/testnet/settings/receiving');
  await connect(page);
  step('set up and link the wallet');
  wallet.holds = true;
  await page.getByRole('button', { name: 'Link this wallet' }).click();
  await expect(page.getByRole('main')).toContainText("This wallet is new, so we'll set it up for");
  await expect(page.getByRole('main')).toContainText('Waiting for your wallet');
  await shoot(page, 'testnet-receiving-new-wallet');
  wallet.holds = false;
  wallet.release();
  await expect(page.getByRole('main')).toContainText(
    'Linked. 3 tips are on their way to your wallet.',
  );
  expect(wallet.signatures).toBe(2);
  await expect(page.getByRole('main')).toContainText('Nothing is waiting');
  await expect(page.getByRole('main')).toContainText(kofi.publicKey());
  await shoot(page, 'testnet-receiving-linked-and-paid');
  // A headless browser calls every tab visible, so the return to this one is announced by hand.
  await receipt.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(receipt.getByRole('main')).not.toContainText('Waiting for you.');
  await receipt.close();

  // Not on the home page, where tips from the tests beside this one push it off the list.
  await visit(page, '/testnet/u/kofi');
  const slip = page.getByRole('main').locator('li').filter({ hasText: 'to @kofi' }).first();
  await expect(slip).toContainText('Paid');
  await slip.getByRole('link').click();
  await expect(page.getByRole('main')).toContainText('Checked against the contract just now');

  const db = connectDb(readFileSync(join(process.env.DEMO_DIR!, 'database-url'), 'utf8'));
  const claims = await db.select().from(submissions).where(eq(submissions.kind, 'claim'));
  await db.$client.end();
  const kept = await chain().getHoldings(kofi.publicKey());
  expect(kept?.get('TUSD')?.balance).toBe(2_0000000n);
  expect(claims).toMatchObject([{ status: 'succeeded' }]);
  console.log(
    `Kofi (${kofi.publicKey()}), claim all three, in XLM and TUSD: succeeded ${claims[0]!.txHash}`,
  );
});

test('D: Mina raises, lowers, removes and revokes her limits', async ({ page }) => {
  const step = logHashes(page, 'Mina');
  const wallet: TestWallet = await installWallet(page, sampleKey('mina'));
  await signIn(page, 'mina', '/testnet/settings/sending');
  await connect(page);
  const tusd = panel(page, 'TUSD');
  const settings = () => visit(page, '/testnet/settings/sending');
  const used = Number(/([\d.]+) used today/.exec(await row(tusd, 'Per day').innerText())![1]);

  step('raise');
  console.log(
    await changeLimits(tusd, async (form) => {
      await form.getByLabel('Per tip', { exact: true }).fill('12');
      await form.getByLabel('Per day', { exact: true }).fill(String(used + 40));
    }),
  );
  await expect(row(tusd, 'Per tip')).toContainText('12');
  await comment(page, '/tip @tunde 12 TUSD for raised', /12 TUSD for "raised"\. Paid\./);

  await settings();
  step('lower');
  const lowered = String(used + 13);
  console.log(
    await changeLimits(tusd, (form) => form.getByLabel('Per day', { exact: true }).fill(lowered)),
  );
  await expect(row(tusd, 'Per day')).toContainText(lowered);
  await comment(
    page,
    '/tip @tunde 5 TUSD for lowered',
    `That would pass your daily limit of ${lowered} TUSD.`,
  );

  await settings();
  step('remove');
  console.log(
    await changeLimits(tusd, async (form) => {
      await form.getByRole('switch', { name: 'No per-tip cap' }).check();
      await form.getByRole('switch', { name: 'No daily cap' }).check();
      await expect(form).toContainText('The total budget is now your only limit.');
    }),
  );
  await expect(row(tusd, 'Per tip')).toContainText('No cap');
  await comment(page, '/tip @tunde 20 TUSD for removed', /20 TUSD for "removed"\. Paid\./);

  await settings();
  step('revoke');
  wallet.signatures = 0;
  await tusd.getByRole('button', { name: 'Revoke' }).click();
  await page.getByRole('button', { name: 'Revoke TUSD' }).click();
  await expect(tusd).toContainText("Revoked. Commend can't move TUSD from this wallet");
  await shoot(page, 'testnet-sending-revoked');
  expect(wallet.signatures).toBe(1);
  const { token } = chain().network.currencies.find(({ code }) => code === 'TUSD')!;
  expect(await chain().allowance(wallet.key.publicKey(), token)).toBe(0n);
  // To someone else, because five tips a day to one person is the most a thread takes.
  await comment(page, '/tip @ada 1 TUSD for revoked', 'Your TUSD Tab is closed.');
  await shoot(page, 'testnet-practice-refused');
});
