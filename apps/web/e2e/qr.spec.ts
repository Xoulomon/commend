import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { connect as connectDb, type Db } from '@commend/core/db';
import { muxedAddress } from '@commend/core/deposits';
import { deposits, tips, users } from '@commend/core/schema';
import { loadNetworks } from '@commend/core/networks';
import { people } from '@commend/fixtures/github';
import { expect, test, type Page } from '@playwright/test';
import { Keypair } from '@stellar/stellar-sdk';
import { eq, isNull, sql } from 'drizzle-orm';
import { openTestnet } from '../../worker/testnet.ts';
import { fieldsOf, payLink, scan } from './phone.ts';
import { shoot } from './shoot.ts';
import { sampleKey, signIn, visit } from './wallet.ts';

const { testnet } = loadNetworks({});
const THREAD = 'https://github.com/mina/centre-court/pull/42';
const main = (page: Page) => page.getByRole('main');
const code = (page: Page) => page.getByRole('img', { name: /^QR code/ });

let db: Db;
test.beforeAll(() => {
  db = connectDb(readFileSync(join(process.env.DEMO_DIR!, 'database-url'), 'utf8'));
});
test.afterAll(() => db.$client.end());

async function newPayer() {
  const payer = Keypair.random();
  await openTestnet(testnet).fund(payer.publicKey());
  return payer;
}

/** Fills in the form, and returns the tip's ID and what the code says. */
async function ask(page: Page, to: string, amount: string, currency = 'XLM', refund = '') {
  await visit(page, `/testnet/tip?thread=${THREAD}&to=${to}`);
  await expect(page.getByRole('radio', { name: new RegExp(to) })).toBeChecked();
  await page.getByLabel('Amount').fill(amount);
  await page.getByLabel('Currency').selectOption(currency);
  await page.getByRole('radio', { name: /QR code/ }).check();
  await page.getByLabel('Where should we return this').fill(refund);
  return async () => {
    await page.getByRole('button', { name: 'Show the QR code' }).click();
    await page.waitForURL(/\/testnet\/tip\/[\da-f-]{36}$/);
    await expect(main(page)).toContainText('Waiting for your payment');
    const link = await scan(code(page));
    return { id: page.url().split('/').at(-1)!, link };
  };
}

/** Every row of every table, as text. */
async function dump(): Promise<{ table: string; row: string }[]> {
  const tables = await db.execute<{ name: string }>(
    sql`select table_name as name from information_schema.tables where table_schema = 'public'`,
  );
  const all = await Promise.all(
    tables.map(async ({ name }) => {
      const rows = await db.execute<{ row: string }>(
        sql`select t::text as row from ${sql.identifier(name)} t`,
      );
      return rows.map(({ row }) => ({ table: name, row }));
    }),
  );
  return all.flat();
}

test('C: a guest pays by QR code, with the name hidden', async ({ page }) => {
  const payer = await newPayer();
  const typo = payer.publicKey().replace(/.$/, (last) => (last === 'A' ? 'B' : 'A'));
  const show = await ask(page, 'tunde', '5', 'XLM', typo);
  await expect(page.getByRole('switch', { name: 'Hide my name' })).toBeChecked();
  await page.getByRole('button', { name: 'Show the QR code' }).click();
  await expect(page.getByRole('alert')).toContainText('not a Stellar account address');
  await page.getByLabel('Where should we return this').fill('');
  await shoot(page, 'clay-tip-by-qr');
  const { link } = await show();
  const memo = fieldsOf(link).memo!;
  await expect(main(page).locator('.memo')).toHaveText(memo);
  await expect(main(page)).toContainText('stays available to @tunde');
  await shoot(page, 'clay-qr-waiting');

  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const { destination, amount } = fieldsOf(link);
  for (const [what, value] of Object.entries({ memo, amount, address: destination })) {
    await page.getByRole('button', { name: `Copy ${what}` }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(value);
  }

  await page.getByRole('button', { name: 'Show an address code' }).click();
  await expect(main(page)).toContainText('Enter 5 XLM yourself.');
  const address = await scan(code(page));
  expect(address).toBe(muxedAddress(destination!, memo));
  await shoot(page, 'clay-qr-address-code');

  const paid = await payLink(payer, link, { asPath: true });
  // Nothing is reloaded or clicked here.
  await expect(main(page)).toContainText('Paid to @tunde');
  await expect(main(page)).toContainText('Anonymous');
  await expect(main(page)).toContainText('Checked against the contract just now');
  console.log(`Guest, QR as a path payment: ${paid}`);
  await shoot(page, 'clay-qr-paid');
});

test('a hidden QR tip from someone signed in shows no account anywhere', async ({ page }) => {
  const payer = await newPayer();
  await signIn(page, 'ada', '/testnet/tip');
  const show = await ask(page, 'tunde', '1.25');
  await page.getByRole('switch', { name: 'Hide my name' }).check();
  const { id, link } = await show();
  const live: string[] = [];
  const stream = page.evaluate(
    (path) =>
      new Promise<string[]>((resolve) => {
        const seen: string[] = [];
        const source = new EventSource(path);
        source.onmessage = ({ data }) => {
          seen.push(data);
          if (/^(paid|held)/.test(data)) resolve(seen);
        };
      }),
    `/api/testnet/tips/${id}/stream`,
  );
  await payLink(payer, link);
  live.push(...(await stream));
  await expect(main(page)).toContainText('Paid to @tunde');

  const [ada] = await db.select().from(users).where(eq(users.login, 'ada'));
  const wallet = sampleKey('ada').publicKey();
  const [tip] = await db.select().from(tips).where(eq(tips.id, id));
  const operationIds = await db
    .select({ id: deposits.operationId })
    .from(deposits)
    .where(eq(deposits.matchedTipId, id));
  const accounts = [ada!.id, `${people.ada.id}`, wallet, payer.publicKey()];

  const mine = async () => {
    const rows = await dump();
    const ids = [id, tip!.commandId, tip!.submissionId!, tip!.chainTipId!];
    return { rows, own: rows.filter(({ row }) => ids.some((each) => row.includes(each))) };
  };
  // Everywhere this tip has left a trace, once the indexer has seen it too.
  const TABLES = [
    ...['tips', 'commands', 'submissions', 'tip_events'],
    ...['deposit_requests', 'deposits', 'chain_events'],
  ];
  await expect
    .poll(async () => (await mine()).own.map(({ table }) => table))
    .toEqual(expect.arrayContaining(TABLES));
  const { rows, own } = await mine();
  expect(rows.filter(({ row }) => row.includes(payer.publicKey()))).toEqual([]);
  for (const { table, row } of own) {
    for (const account of accounts) expect(row, table).not.toContain(account);
  }

  // Someone else looks.
  const stranger = await page.context().browser()!.newContext();
  const get = async (path: string) =>
    (await stranger.request.get(new URL(path, page.url()).href)).text();
  const pages = {
    receipt: await get(`/testnet/tip/${id}`),
    data: await get(`/testnet/tip/${id}/__data.json`),
    api: await get(`/api/testnet/tips/${id}`),
    stream: live.join('\n'),
  };
  expect(pages.receipt).toContain('Anonymous');
  expect(JSON.parse(pages.api).tip).toMatchObject({ from: null, isHidden: true });
  const secrets = [...accounts, fieldsOf(link).memo!, ...operationIds.map((each) => each.id)];
  for (const [name, text] of Object.entries(pages)) {
    for (const secret of [...secrets, 'ada']) expect(text, name).not.toContain(secret);
  }
  const home = await get('/testnet');
  await stranger.close();
  for (const secret of [payer.publicKey(), ada!.id, fieldsOf(link).memo!]) {
    expect(home).not.toContain(secret);
  }
  console.log(`Searched ${rows.length} rows, 4 answers about ${id} and the home page: no account`);
});

test('a wrong amount is explained, and a payment without a memo is only recorded', async ({
  page,
}) => {
  const payer = await newPayer();
  const { id, link } = await (await ask(page, 'mina', '2'))();
  const low = await payLink(payer, link, { amount: '0.05' });
  await expect(main(page)).toContainText("0.05 XLM, which can't be sent on");
  await expect(main(page)).toContainText('quote reference');
  await shoot(page, 'clay-qr-wrong-amount');
  const before = await db.$count(deposits, isNull(deposits.memo));
  const bare = await payLink(payer, link, { memo: null });
  await expect
    .poll(() => db.$count(deposits, isNull(deposits.memo)), { timeout: 45_000 })
    .toBeGreaterThan(before);
  expect((await db.select().from(tips).where(eq(tips.id, id)))[0]!.state).toBe('awaiting_deposit');
  console.log(`Too little: ${low}. No memo: ${bare}. Neither made a tip`);

  await test.step('after an hour the page says so, and a payment still counts', async () => {
    await db
      .update(tips)
      .set({ createdAt: sql`now() - interval '61 minutes'` })
      .where(eq(tips.id, id));
    await expect(main(page)).toContainText('This code has expired');
    await shoot(page, 'clay-qr-expired');
    const late = await payLink(payer, link, { amount: '3' });
    await expect(main(page)).toContainText('Held for @mina');
    await expect(main(page)).toContainText('It has no end date');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('3 XLM');
    console.log(`Late, and 3 XLM instead of 2: ${late}`);
    await shoot(page, 'clay-qr-held');
  });
});

test('a tip in a stablecoin carries its issuer', async ({ page }) => {
  const issuer = sampleKey('issuer');
  const refund = sampleKey('ada').publicKey();
  const { link } = await (await ask(page, 'tunde', '1.5', 'TUSD', refund))();
  expect(fieldsOf(link)).toMatchObject({
    ...{ amount: '1.5', asset_code: 'TUSD', asset_issuer: issuer.publicKey() },
    ...{ memo_type: 'MEMO_ID', network_passphrase: testnet.passphrase },
  });
  await expect(main(page)).toContainText('goes to the refund address you gave');
  await shoot(page, 'clay-qr-stablecoin');
  // The other code, as a wallet that only reads addresses would pay it.
  await page.getByRole('button', { name: 'Show an address code' }).click();
  const hash = await payLink(issuer, link, { to: await scan(code(page)), memo: null });
  await expect(main(page)).toContainText('Paid to @tunde');
  console.log(`TUSD by QR: ${hash}`);
});
