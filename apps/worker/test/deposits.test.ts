import { walletTipId, type Chain } from '@commend/core/chain';
import type { Db } from '@commend/core/db';
import { createQrTip } from '@commend/core/deposits';
import type { Arrival, readPayments } from '@commend/core/horizon';
import { oldDepositNonce } from '@commend/core/ids';
import { UNIT } from '@commend/core/money';
import {
  commands,
  cursors,
  depositRequests,
  deposits,
  jobs,
  tips,
  users,
} from '@commend/core/schema';
import { parseThreadUrl } from '@commend/core/web-tips';
import { people } from '@commend/fixtures/github';
import { Keypair } from '@stellar/stellar-sdk';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, test } from 'vitest';
import { createTestDb } from '../../../packages/core/test/postgres.ts';
import { watchDeposits } from '../deposits.ts';
import { giveUpOnTips, submitTips } from '../submitter.ts';
import { expireWaiting } from '../upkeep.ts';
import { DEPOSIT, FakeLedger, github, seed } from './setup.ts';

let db: Db;
let ledger: FakeLedger;
let chain: Chain;
let history: Arrival[];
let nextOperation: bigint;
const opened: Db[] = [];

beforeEach(async () => {
  db = await createTestDb();
  opened.push(db);
  await seed(db);
  ledger = new FakeLedger();
  ledger.linked.add(people.tunde.id);
  chain = ledger.chain();
  history = [];
  // As large as real ones, which don't fit in a JavaScript number.
  nextOperation = 27862792878981121n;
});
afterAll(() => Promise.all(opened.map((each) => each.$client.end())));

const base = {
  thread: parseThreadUrl('https://github.com/mina/centre-court/pull/42')!,
  ...{ receiver: 'tunde', currency: 'XLM', amount: 5n * UNIT, note: null, hidden: true },
  refundAddress: null as string | null,
};
async function ask(
  change: Partial<typeof base> = {},
  tipper: typeof users.$inferSelect | null = null,
) {
  const tipId = await createQrTip({ db, chain }, github, tipper, { ...base, ...change });
  const [request] = await db.select().from(depositRequests).where(eq(depositRequests.tipId, tipId));
  return { tipId, memo: request!.memo };
}

/** Horizon, two payments to a page. */
const horizon: typeof readPayments = async (_network, account, cursor) => {
  expect(account).toBe(DEPOSIT);
  const from = cursor === null ? 0 : history.findIndex((each) => each.operationId === cursor) + 1;
  const arrivals = history.slice(from, from + 2);
  return {
    ...{ arrivals, cursor: arrivals.at(-1)?.operationId ?? cursor },
    more: from + 2 < history.length,
  };
};
function pay(memo: string | null, amount = 5n * UNIT, currency = 'XLM') {
  const operationId = `${nextOperation++}`;
  history.push({ operationId, memo, amount, currency });
  return operationId;
}
/** The watcher, and then every job it queued. */
async function work() {
  await watchDeposits({ db, chain }, horizon);
  for (const job of await db.select().from(jobs).where(eq(jobs.kind, 'submit_tip'))) {
    await submitTips({ db, chain }, job.payload.commandId!);
    await db.delete(jobs).where(eq(jobs.id, job.id));
  }
}
const allTips = () => db.select().from(tips).orderBy(tips.createdAt);
const tipOf = async (id: string) => (await db.select().from(tips).where(eq(tips.id, id)))[0]!;
const unmatched = async () =>
  (await db.select().from(deposits)).filter(({ matchedTipId }) => matchedTipId === null);

/** Recorded, but no tip started and nothing left our account. */
async function expectOnlyRecorded(tipId: string, operationId: string) {
  expect((await tipOf(tipId)).state).toBe('awaiting_deposit');
  expect(await unmatched()).toMatchObject([{ operationId }]);
  expect(await allTips()).toHaveLength(1);
  expect(ledger.payments).toEqual([]);
}

describe('PRD section 6, QR cases', () => {
  test('the right amount is sent on', async () => {
    const { tipId, memo } = await ask();
    pay(memo);
    await work();
    expect(await tipOf(tipId)).toMatchObject({ state: 'paid', amount: 5n * UNIT });
    expect(ledger.payments).toHaveLength(1);
  });

  test('another amount within the limits: the tip is what arrived', async () => {
    const { tipId, memo } = await ask();
    pay(memo, 32n * UNIT + 1n);
    await work();
    const tip = await tipOf(tipId);
    expect(tip).toMatchObject({ state: 'paid', amount: 32n * UNIT + 1n });
    expect(ledger.tips.get(tip.chainTipId!)!.amount).toBe(32n * UNIT + 1n);
    const [command] = await db.select().from(commands);
    expect(command!.total).toBe(32n * UNIT + 1n);
  });

  test.each([
    ['one unit below the minimum', UNIT / 10n - 1n],
    ['one unit above the maximum', 1000n * UNIT + 1n],
  ])('%s is recorded as unmatched', async (_name, amount) => {
    const { tipId, memo } = await ask();
    const operationId = pay(memo, amount);
    await work();
    await expectOnlyRecorded(tipId, operationId);
  });

  test('exactly the minimum and the maximum are tips', async () => {
    const [low, high] = [await ask(), await ask()];
    pay(low.memo, UNIT / 10n);
    pay(high.memo, 1000n * UNIT);
    await work();
    expect((await allTips()).map(({ state }) => state)).toEqual(['paid', 'paid']);
  });

  test.each([
    ['a missing memo', null],
    ['an unknown memo', '999999999999'],
  ])('%s is recorded as unmatched, even with one request open', async (_name, memo) => {
    const { tipId } = await ask();
    const operationId = pay(memo);
    await work();
    await expectOnlyRecorded(tipId, operationId);
  });

  test('a listed currency that was not asked for is recorded as unmatched', async () => {
    const { tipId, memo } = await ask();
    const operationId = pay(memo, 5n * UNIT, 'USDC');
    await work();
    await expectOnlyRecorded(tipId, operationId);
  });

  test('paid after 60 minutes, it still counts', async () => {
    const { tipId, memo } = await ask();
    await db.update(tips).set({ createdAt: sql`now() - interval '61 minutes'` });
    await expireWaiting(db, 'testnet');
    expect(await tipOf(tipId)).toMatchObject({ state: 'cancelled', errorCode: 'NotPaid' });
    pay(memo);
    await work();
    expect(await tipOf(tipId)).toMatchObject({ state: 'paid', errorCode: null });
  });

  test('paid twice with one memo, it is two tips', async () => {
    const { tipId, memo } = await ask();
    pay(memo);
    pay(memo, 7n * UNIT);
    await work();
    const both = await allTips();
    expect(both.map(({ state, amount }) => [state, amount])).toEqual([
      ['paid', 5n * UNIT],
      ['paid', 7n * UNIT],
    ]);
    expect(both[0]!.id).toBe(tipId);
    expect(both.every(({ hidden }) => hidden)).toBe(true);
    expect(new Set(ledger.payments).size).toBe(2);
    expect(await unmatched()).toEqual([]);
  });
});

describe('the watcher', () => {
  test('payments made while it was stopped are found, and each counts once', async () => {
    const requests = [await ask(), await ask(), await ask()];
    for (const { memo } of requests) pay(memo);
    await work();
    await work();
    expect(ledger.payments).toHaveLength(3);
    expect(await db.select().from(cursors)).toMatchObject([
      { position: history.at(-1)!.operationId },
    ]);
  });

  test('without its position it reads everything again and pays nothing twice', async () => {
    const { memo } = await ask();
    pay(memo);
    pay(null);
    await work();
    await db.delete(cursors);
    await work();
    expect(ledger.payments).toHaveLength(1);
    expect(await db.$count(deposits)).toBe(2);
  });

  test('two at once make one tip', async () => {
    const { memo } = await ask();
    pay(memo);
    await Promise.all([1, 2, 3].map(() => watchDeposits({ db, chain }, horizon)));
    await work();
    expect(ledger.payments).toHaveLength(1);
    expect(await allTips()).toHaveLength(1);
  });

  test('a failure halfway through leaves the position where it was', async () => {
    const { memo } = await ask();
    pay(null);
    pay(memo);
    let calls = 0;
    const failing: Chain = {
      ...chain,
      getToken: async (token) => {
        if (++calls === 2) throw new Error('RPC is away');
        return chain.getToken(token);
      },
    };
    await expect(watchDeposits({ db, chain: failing }, horizon)).rejects.toThrow('RPC is away');
    expect(await db.$count(cursors)).toBe(0);
    await work();
    expect(ledger.payments).toHaveLength(1);
    expect(await db.$count(deposits)).toBe(2);
  });
});

describe('sending it on', () => {
  test('a refusal never ends the tip, because we hold the money', async () => {
    const { tipId, memo } = await ask();
    pay(memo);
    ledger.refuse = () => 'Paused';
    await expect(work()).rejects.toMatchObject({ code: 'Paused' });
    const tip = await tipOf(tipId);
    await giveUpOnTips({ db, chain }, tip.commandId);
    expect(await tipOf(tipId)).toMatchObject({ state: 'submitting', errorCode: 'Paused' });
    // The job is gone after its last attempt. The watcher brings it back.
    await db.delete(jobs);
    ledger.refuse = () => null;
    await work();
    expect(await tipOf(tipId)).toMatchObject({ state: 'paid', errorCode: null });
  });

  test('the refund address is the one that was typed, or none', async () => {
    const refundAddress = Keypair.random().publicKey();
    const [typed, skipped] = [await ask({ refundAddress }), await ask()];
    pay(typed.memo);
    pay(skipped.memo);
    await work();
    expect(ledger.refundTo.sort()).toEqual([refundAddress, null].sort());
  });
});

describe('the ID it is sent on under', () => {
  const oldId = (operationId: string) =>
    walletTipId(DEPOSIT, oldDepositNonce('testnet', operationId));

  test("can't be worked out from the payment", async () => {
    const { tipId, memo } = await ask();
    const operationId = pay(memo);
    await work();
    const { chainTipId } = await tipOf(tipId);
    expect(chainTipId).toBe(walletTipId(DEPOSIT, chain.depositNonce(operationId)));
    expect(ledger.payments).toEqual([chainTipId]);
    expect(chainTipId).not.toBe(oldId(operationId));
  });

  test('a payment that was waiting under an old ID still goes out, once', async () => {
    const { tipId, memo } = await ask();
    const operationId = pay(memo);
    await watchDeposits({ db, chain }, horizon);
    await db.update(tips).set({ chainTipId: oldId(operationId) });
    await work();
    expect(await tipOf(tipId)).toMatchObject({ state: 'paid' });
    expect(ledger.payments).toEqual([oldId(operationId)]);
  });

  test('a payment sent under an old ID is not sent again when it is read anew', async () => {
    const { tipId, memo } = await ask();
    const operationId = pay(memo);
    const tip = { receiver: people.tunde.id, token: '', amount: 5n * UNIT, refundTo: null };
    ledger.tips.set(oldId(operationId), { ...tip, expiresAt: new Date(), status: 'Paid' });
    await work();
    expect(await tipOf(tipId)).toMatchObject({ state: 'paid', chainTipId: oldId(operationId) });
    expect(ledger.payments).toEqual([]);
  });
});

describe('a request', () => {
  test('has twelve random digits', async () => {
    const memos = [await ask(), await ask()].map(({ memo }) => memo);
    for (const memo of memos) expect(memo).toMatch(/^[1-9]\d{11}$/);
    expect(memos[0]).not.toBe(memos[1]);
  });

  test('stores no tipper when the name is hidden, even for someone signed in', async () => {
    const { id: githubId, login } = people.mina;
    const [mina] = await db.insert(users).values({ githubId, login }).returning();
    const [hidden, shown] = [await ask({}, mina), await ask({ hidden: false }, mina)];
    expect((await tipOf(hidden.tipId)).tipperUserId).toBeNull();
    expect((await tipOf(shown.tipId)).tipperUserId).toBe(mina!.id);
    const rows = await db.select().from(commands);
    expect(rows.every(({ tipperUserId }) => tipperUserId === null)).toBe(true);
  });

  test('is refused before any money moves if it could not end well', async () => {
    const refused = (change: Partial<typeof base>, code: string) =>
      expect(ask(change)).rejects.toMatchObject({ code });
    await refused({ amount: 1000n * UNIT + 1n }, 'AboveMaxTip');
    await refused({ amount: 1n }, 'AmountInvalid');
    await refused({ receiver: 'stranger' }, 'NotAContributor');
    await refused({ refundAddress: DEPOSIT }, 'RefundUnusable');
    chain.getHoldings = async (wallet) =>
      new Map([['XLM', wallet === DEPOSIT ? { balance: 0n, isFrozen: false } : null]]);
    await refused({ refundAddress: Keypair.random().publicKey() }, 'RefundUnusable');
    // We have no trustline for it, so nobody could pay us.
    await refused({ currency: 'USDC' }, 'QrOff');
    expect(await db.$count(tips)).toBe(0);
  });
});
