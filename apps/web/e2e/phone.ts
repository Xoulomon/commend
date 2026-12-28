/** Stands in for a phone wallet: it reads the code from the picture on the screen, and pays exactly
 * what the code says. */
import { loadNetworks } from '@commend/core/networks';
import { expect, type Locator, type Page } from '@playwright/test';
import {
  Account,
  Asset,
  Keypair,
  Memo,
  Operation,
  rpc,
  TransactionBuilder,
} from '@stellar/stellar-sdk';
import decodeQR from 'qr/decode.js';
import { openTestnet } from '../../worker/testnet.ts';
import { visit } from './wallet.ts';

const { testnet } = loadNetworks({});
const THREAD = 'https://github.com/mina/centre-court/pull/42';
export const main = (page: Page) => page.getByRole('main');
export const code = (page: Page) => page.getByRole('img', { name: /^QR code/ });

/** The code's text, from its pixels. */
export async function scan(code: Locator): Promise<string> {
  const png = (await code.screenshot()).toString('base64');
  const image = await code.page().evaluate(async (data) => {
    const picture = new Image();
    picture.src = `data:image/png;base64,${data}`;
    await picture.decode();
    const canvas = document.createElement('canvas');
    canvas.width = picture.width;
    canvas.height = picture.height;
    const context = canvas.getContext('2d')!;
    context.drawImage(picture, 0, 0);
    const { width, height, data: pixels } = context.getImageData(0, 0, canvas.width, canvas.height);
    return { width, height, data: [...pixels] };
  }, png);
  return decodeQR({ ...image, data: new Uint8Array(image.data) });
}

/** The fields of a payment link, as SEP-7 names them. */
export const fieldsOf = (link: string): Record<string, string> =>
  Object.fromEntries(new URLSearchParams(link.slice(link.indexOf('?') + 1).replaceAll('+', '%2B')));

/** Pays what the link says, except where told otherwise. Returns the hash. */
export async function payLink(
  payer: Keypair,
  link: string,
  change: { amount?: string; memo?: string | null; asPath?: boolean; to?: string } = {},
): Promise<string> {
  const fields = fieldsOf(link);
  const { amount = fields.amount!, memo = fields.memo!, asPath } = change;
  const asset = fields.asset_code
    ? new Asset(fields.asset_code, fields.asset_issuer)
    : Asset.native();
  const destination = change.to ?? fields.destination!;
  const server = new rpc.Server(testnet.rpcUrl);
  const { sequence } = await server
    .getAccount(payer.publicKey())
    .then((account) => ({ sequence: account.sequenceNumber() }));
  const builder = new TransactionBuilder(new Account(payer.publicKey(), sequence), {
    fee: '10000',
    networkPassphrase: fields.network_passphrase!,
  }).setTimeout(60);
  builder.addOperation(
    asPath
      ? Operation.pathPaymentStrictSend({
          ...{ sendAsset: asset, sendAmount: amount, destAsset: asset, destMin: amount },
          ...{ destination, path: [] },
        })
      : Operation.payment({ asset, amount, destination }),
  );
  if (memo) builder.addMemo(Memo.id(memo));
  const transaction = builder.build();
  transaction.sign(payer);
  const { hash } = await server.sendTransaction(transaction);
  const { status } = await server.pollTransaction(hash, { attempts: 40 });
  if (status !== 'SUCCESS') throw new Error(`Payment ${hash}: ${status}`);
  return hash;
}

/** A new account on testnet, with play money. */
export async function newPayer() {
  const payer = Keypair.random();
  await openTestnet(testnet).fund(payer.publicKey());
  return payer;
}

/** Fills in the form, and returns the tip's ID and what the code says. */
export async function ask(page: Page, to: string, amount: string, currency = 'XLM', refund = '') {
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
