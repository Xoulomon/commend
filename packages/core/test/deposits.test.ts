import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Keypair, MuxedAccount } from '@stellar/stellar-sdk';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { muxedAddress, paymentLink } from '../deposits.ts';
import { readPayments } from '../horizon.ts';
import { depositNonce, oldDepositNonce } from '../ids.ts';
import { loadNetworks } from '../networks.ts';

const { testnet } = loadNetworks({});
const usdc = testnet.currencies.find(({ code }) => code === 'USDC')!;
const [US, PAYER] = [Keypair.random().publicKey(), Keypair.random().publicKey()];

test('the payment link is encoded as SEP-7 says', () => {
  const to = { address: US, memo: '123456789012' };
  expect(paymentLink(testnet, { ...to, currency: 'XLM', amount: 50_000_000n })).toBe(
    `web+stellar:pay?destination=${US}&amount=5&memo=123456789012&memo_type=MEMO_ID` +
      '&network_passphrase=Test%20SDF%20Network%20%3B%20September%202015',
  );
  expect(paymentLink(testnet, { ...to, currency: 'USDC', amount: 1_234_567n })).toBe(
    `web+stellar:pay?destination=${US}&amount=0.1234567&asset_code=USDC` +
      `&asset_issuer=${usdc.issuer}&memo=123456789012&memo_type=MEMO_ID` +
      '&network_passphrase=Test%20SDF%20Network%20%3B%20September%202015',
  );
  const mainnet = { ...testnet, name: 'mainnet' as const };
  expect(paymentLink(mainnet, { ...to, currency: 'XLM', amount: 1n })).toBe(
    `web+stellar:pay?destination=${US}&amount=0.0000001&memo=123456789012&memo_type=MEMO_ID`,
  );
});

test('a payment always gives the same nonce, and its neighbour another', () => {
  const secret = Buffer.alloc(32, 1);
  const payment = '27862792878981121';
  const nonce = depositNonce(secret, 'testnet', payment);
  expect(nonce).toMatch(/^[\da-f]{64}$/);
  expect(depositNonce(secret, 'testnet', payment)).toBe(nonce);
  // These two are the same as JavaScript numbers.
  expect(depositNonce(secret, 'testnet', '27862792878981120')).not.toBe(nonce);
  expect(depositNonce(secret, 'mainnet', payment)).not.toBe(nonce);
  // Everything but the secret is public, so without it nobody may get the same.
  expect(depositNonce(Buffer.alloc(32, 2), 'testnet', payment)).not.toBe(nonce);
  expect(oldDepositNonce('testnet', payment)).not.toBe(nonce);
});

/** Records shaped as testnet's Horizon 30 sends them. */
let nextId = 1;
const record = (type: string, fields: object, transaction: object = { memo_type: 'none' }) => {
  const id = `${27862792878981120n + BigInt(nextId++)}`;
  return { id, paging_token: id, transaction_successful: true, type, transaction, ...fields };
};
const native = { asset_type: 'native' };
const inUsdc = { asset_type: 'credit_alphanum4', asset_code: 'USDC', asset_issuer: usdc.issuer };
const id = (memo: string) => ({ memo_type: 'id', memo });
const toUs = { from: PAYER, to: US };
let records: object[] = [];
const asked: string[] = [];
const server = createServer((request, response) => {
  asked.push(request.url!);
  const isEffects = request.url!.includes('/effects');
  const effects = [
    { type: 'account_debited', account: PAYER, amount: '12.5000000' },
    { type: 'account_credited', account: US, amount: '12.5000000' },
  ];
  response.setHeader('content-type', 'application/json');
  response.end(JSON.stringify({ _embedded: { records: isEffects ? effects : records } }));
});
beforeAll(() => new Promise<void>((resolve) => void server.listen(0, '127.0.0.1', resolve)));
afterAll(() => void server.close());

async function read(...given: object[]) {
  records = given;
  const horizonUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const { arrivals, ...rest } = await readPayments({ ...testnet, horizonUrl }, US, '7');
  return { ...rest, arrivals: arrivals.map((each) => ({ ...each, operationId: undefined })) };
}

test('money that arrives in any way is seen', async () => {
  const transfer = { type: 'transfer', ...toUs };
  const given = [
    record('payment', { ...native, ...toUs, amount: '5.0000000' }, id('123456789012')),
    record('path_payment_strict_receive', { ...inUsdc, ...toUs, amount: '0.0100000' }, id('2')),
    record('path_payment_strict_send', { ...inUsdc, ...toUs, amount: '1.9999999' }, id('3')),
    record('account_merge', { account: PAYER, into: US }, id('4')),
    record('invoke_host_function', {
      asset_balance_changes: [
        // Contract calls can't have a memo, so the ID comes with the address.
        { ...native, ...transfer, amount: '1.0000000', destination_muxed_id: '5' },
        { ...native, ...transfer, amount: '2.0000000' },
        { ...inUsdc, ...transfer, amount: '3.0000000', destination_muxed_id: '5' },
        { ...native, ...transfer, to: PAYER, amount: '9.0000000' },
      ],
    }),
  ];
  expect(await read(...given)).toEqual({
    arrivals: [
      { memo: '123456789012', currency: 'XLM', amount: 5_0000000n },
      { memo: '2', currency: 'USDC', amount: 100_000n },
      { memo: '3', currency: 'USDC', amount: 1_9999999n },
      { memo: '4', currency: 'XLM', amount: 12_5000000n },
      { memo: '5', currency: 'XLM', amount: 3_0000000n },
      { memo: '5', currency: 'USDC', amount: 3_0000000n },
    ],
    cursor: (given.at(-1) as { id: string }).id,
    more: false,
  });
  expect(asked[0]).toBe(`/accounts/${US}/payments?order=asc&limit=200&join=transactions&cursor=7`);
});

test('what is not a payment to us, or not in a listed currency, is ignored', async () => {
  const fake = { ...inUsdc, asset_issuer: PAYER };
  const { arrivals } = await read(
    record('create_account', { account: US, funder: PAYER, starting_balance: '10000.0000000' }),
    record('payment', { ...native, from: US, to: PAYER, amount: '5.0000000' }),
    record('payment', { ...native, from: US, to: US, amount: '5.0000000' }),
    record('payment', { ...fake, ...toUs, amount: '5.0000000' }),
    record('payment', { ...native, ...toUs, amount: '5.0000000', transaction_successful: false }),
    record('account_merge', { account: US, into: PAYER }),
    record('invoke_host_function', { asset_balance_changes: null }),
  );
  expect(arrivals).toEqual([]);
});

test('a memo counts as an ID, as text or inside the address, and never as a hash', async () => {
  const pay = (transaction: object, muxed?: string) =>
    record(
      'payment',
      { ...native, ...toUs, amount: '1.0000000', ...(muxed && { to_muxed_id: muxed }) },
      transaction,
    );
  const { arrivals } = await read(
    pay({ memo_type: 'text', memo: '123456789012' }),
    pay({ memo_type: 'hash', memo: 'gghm9bn7YDLMYqJE79weuCIMqcIYqRZyAUrpTyAzhVA=' }),
    pay({ memo_type: 'none' }),
    pay({ memo_type: 'text', memo: '' }),
    pay({ memo_type: 'none' }, '123456789012'),
    pay(id('123456789012'), '123456789012'),
    // Two that disagree. We don't guess which one was meant.
    pay(id('123456789012'), '999999999999'),
  );
  expect(arrivals.map(({ memo }) => memo)).toEqual([
    ...['123456789012', null, null, null],
    ...['123456789012', '123456789012', null],
  ]);
});

test('the address code holds our account and the memo', () => {
  const muxed = MuxedAccount.fromAddress(muxedAddress(US, '123456789012'), '0');
  expect([muxed.baseAccount().accountId(), muxed.id()]).toEqual([US, '123456789012']);
});
