import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from '@commend/core/config';
import { openChains } from '@commend/core/chain';
import { connect as connectDb } from '@commend/core/db';
import { readDemo } from '@commend/core/demo';
import { submissions } from '@commend/core/schema';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { eq } from 'drizzle-orm';
import { connect, installWallet, sampleKey, signIn, visit, type TestWallet } from './wallet.ts';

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
  await line.getByRole('link', { name: 'Receipt' }).click();
  await expect(page.getByRole('main')).toContainText('Checked against the contract just now');
  await expect(page.getByRole('main')).toContainText('@sam');
  await expect(page.getByRole('link', { name: 'See it on Stellar' })).toBeVisible();

  await test.step('Sam tips once more, straight from the wallet and without a name', async () => {
    step('tip from the wallet');
    await visit(page, '/testnet/tip?thread=https://github.com/mina/centre-court/pull/42&to=tunde');
    await expect(page.getByRole('radio', { name: /tunde/ })).toBeChecked();
    await page.getByLabel('Amount').fill('2.5');
    await page.getByRole('switch', { name: 'Hide my name' }).check();
    await expect(page.getByRole('main')).toContainText('wallet address may still be traced');
    wallet.signatures = 0;
    await page.getByRole('button', { name: 'Send 2.5 XLM' }).click();
    await page.waitForURL(/\/testnet\/tip\/[\da-f-]{36}$/);
    await expect(page.getByRole('main')).toContainText('Checked against the contract just now');
    await expect(page.getByRole('main')).toContainText('Anonymous');
    await expect(page.getByRole('main')).toContainText('Paid');
    expect(wallet.signatures).toBe(1);
  });

  await test.step('signing out ends the session', async () => {
    await visit(page, '/testnet/settings/account');
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByRole('link', { name: /Sign in/ })).toBeVisible();
    expect((await page.request.get('/api/testnet/tabs')).status()).toBe(401);
  });
});

test('B: Kofi claims into an account that did not exist', async ({ page }) => {
  const step = logHashes(page, 'Kofi');
  const kofi = sampleKey('kofi');
  const wallet = await installWallet(page, kofi);
  await signIn(page, 'kofi', '/testnet/settings/receiving');
  await expect(page.getByRole('main')).toContainText('2 tips are waiting for you.');
  expect(await chain().getHoldings(kofi.publicKey())).toBeNull();
  await connect(page);
  step('set up and link the wallet');
  await page.getByRole('button', { name: 'Link this wallet' }).click();
  await expect(page.getByRole('main')).toContainText("This wallet is new, so we'll set it up for");
  await expect(page.getByRole('main')).toContainText(
    'Linked. 2 tips are on their way to your wallet.',
  );
  expect(wallet.signatures).toBe(2);
  await expect(page.getByRole('main')).toContainText('Nothing is waiting');
  await expect(page.getByRole('main')).toContainText(kofi.publicKey());

  await visit(page, '/testnet');
  const slip = page.locator('.latest li').filter({ hasText: 'to @kofi' }).first();
  await expect(slip).toContainText('Paid');
  await slip.getByRole('link').click();
  await expect(page.getByRole('main')).toContainText('Checked against the contract just now');

  const db = connectDb(readFileSync(join(process.env.DEMO_DIR!, 'database-url'), 'utf8'));
  const claims = await db.select().from(submissions).where(eq(submissions.kind, 'claim'));
  await db.$client.end();
  expect(claims).toMatchObject([{ status: 'succeeded' }]);
  console.log(`Kofi (${kofi.publicKey()}), claim both tips: succeeded ${claims[0]!.txHash}`);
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
  expect(wallet.signatures).toBe(1);
  const { token } = chain().network.currencies.find(({ code }) => code === 'TUSD')!;
  expect(await chain().allowance(wallet.key.publicKey(), token)).toBe(0n);
  // To someone else, because five tips a day to one person is the most a thread takes.
  await comment(page, '/tip @ada 1 TUSD for revoked', 'Your TUSD Tab is closed.');
});
