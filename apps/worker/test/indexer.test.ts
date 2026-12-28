import type { Chain, ChainEvent, ChainTab, ChainWallet } from '@commend/core/chain';
import type { Db } from '@commend/core/db';
import { chainEvents, jobs, repos, tabs, tips, walletLinks } from '@commend/core/schema';
import { people } from '@commend/fixtures/github';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { createTestDb } from '../../../packages/core/test/postgres.ts';
import { indexEvents, reconcile } from '../indexer.ts';
import { submitTips } from '../submitter.ts';
import { expireWaiting, extendStorage, priceTip, refundExpired, toCents } from '../upkeep.ts';
import { comment, FakeLedger, network, openTab, seed, statesOf, tipsOf } from './setup.ts';

let db: Db;
let repo: typeof repos.$inferSelect;
let ledger: FakeLedger;
let chain: Chain;
let events: ChainEvent[];
let wallets: Map<number, ChainWallet>;
let onChainTabs: Map<string, ChainTab>;
const opened: Db[] = [];
const XLM = network.currencies[0]!.token;

beforeEach(async () => {
  db = await createTestDb();
  opened.push(db);
  repo = await seed(db);
  ledger = new FakeLedger();
  events = [];
  wallets = new Map();
  onChainTabs = new Map();
  chain = {
    ...ledger.chain(),
    // Two to a page, so that paging is always exercised.
    getEvents: async (cursor) => {
      const from = cursor === null ? 0 : Number(cursor);
      const page = events.slice(from, from + 2);
      const next = from + page.length;
      return { events: page, cursor: `${next}`, more: next < events.length };
    },
    getWallet: async (id) => wallets.get(id) ?? null,
    getTab: async (owner) => onChainTabs.get(owner) ?? null,
  };
});
afterAll(() => Promise.all(opened.map((each) => each.$client.end())));

const emit = (type: string, topics: unknown[], fields: Record<string, unknown> = {}) =>
  events.push({
    ...{ id: `event-${events.length}`, ledger: 100 + events.length, txHash: 'aa' },
    ...{ type, topics, fields },
  });
/** Pays a tip on the fake ledger, with its event. */
const pay = async (body: string) => {
  const id = await comment(db, repo, body);
  await submitTips({ db, chain }, id);
  for (const tip of await tipsOf(db, id)) {
    emit('tip_sent', [tip.chainTipId, 'mina-wallet', `${tip.receiverGithubId}`], {
      ...{ token: XLM, amount: `${tip.amount}` },
    });
  }
  return id;
};
const index = () => indexEvents({ db, chain });
const readEvents = () =>
  db
    .select()
    .from(chainEvents)
    .orderBy(sql`${chainEvents.eventId} collate "C"`);

describe('indexing', () => {
  test('deleted events come back exactly as they were', async () => {
    await pay('/tip @tunde 5');
    await pay('/tip team 10');
    emit('config_changed', []);
    await index();
    const before = await readEvents();
    const tipsBefore = await db.select().from(tips);
    expect(before).toHaveLength(5);

    await db.delete(chainEvents);
    await index();
    expect(await readEvents()).toEqual(before);
    expect(await db.select().from(tips)).toEqual(tipsBefore);
  });

  test('indexing again adds nothing, and new events are picked up', async () => {
    await pay('/tip @ada 5');
    await index();
    await index();
    expect(await db.$count(chainEvents)).toBe(1);
    await pay('/tip @ada 6');
    await index();
    expect(await db.$count(chainEvents)).toBe(2);
  });

  test('a claim and a refund move the held tips', async () => {
    const claimed = await pay('/tip @ada 5');
    const refunded = await pay('/tip @kofi 5');
    const [[claimTip], [refundTip]] = [await tipsOf(db, claimed), await tipsOf(db, refunded)];
    ledger.tips.get(claimTip!.chainTipId!)!.status = 'Paid';
    ledger.tips.get(refundTip!.chainTipId!)!.status = 'Refunded';
    emit('tip_claimed', [claimTip!.chainTipId, `${people.ada.id}`]);
    emit('tip_refunded', [refundTip!.chainTipId]);
    await index();
    expect([...(await statesOf(db, claimed)), ...(await statesOf(db, refunded))]).toEqual([
      ...['paid', 'refunded'],
    ]);
  });

  test('a tip sent directly to the contract is stored but creates no tip', async () => {
    emit('tip_sent', ['ff'.repeat(32), 'stranger', '7'], { token: XLM, amount: '1' });
    await index();
    expect(await db.$count(chainEvents)).toBe(1);
    expect(await db.$count(tips)).toBe(0);
  });

  test('wallets and Tabs copy what the ledger holds now, not what an old event said', async () => {
    const readyAt = new Date('2026-12-30T00:00:00Z');
    wallets.set(people.ada.id, { address: 'new', relink: { address: 'next', readyAt } });
    emit('wallet_linked', [`${people.ada.id}`], { wallet: 'old' });
    const tab = { githubId: people.mina.id, remaining: 7n, perTipCap: null, dailyCap: 3n };
    onChainTabs.set('second-wallet', { ...tab, spentToday: 0n, liveUntilLedger: 9 });
    emit('tab_set', ['second-wallet', XLM], { budget: '100' });
    emit('tab_closed', ['mina-wallet', XLM]);
    await index();
    expect(await db.select().from(walletLinks)).toMatchObject([
      { address: 'new', relinkAddress: 'next', relinkReadyAt: readyAt },
    ]);
    const rows = await db.select().from(tabs).orderBy(tabs.ownerAddress);
    expect(rows).toMatchObject([
      { ownerAddress: 'mina-wallet', closedAt: expect.any(Date) },
      { ownerAddress: 'second-wallet', remaining: 7n, dailyCap: 3n, closedAt: null },
    ]);
  });

  test('a failed page moves neither the cursor nor the data', async () => {
    const id = await pay('/tip @ada 5');
    const [tip] = await tipsOf(db, id);
    ledger.tips.get(tip!.chainTipId!)!.status = 'Paid';
    const getTips = chain.getTips;
    chain.getTips = () => Promise.reject(new Error('RPC is down'));
    await expect(index()).rejects.toThrow('RPC is down');
    expect(await db.$count(chainEvents)).toBe(0);
    chain.getTips = getTips;
    await index();
    expect(await statesOf(db, id)).toEqual(['paid']);
  });

  test('reconciling finds a claim whose event was missed', async () => {
    const id = await pay('/tip @ada 5');
    ledger.tips.get((await tipsOf(db, id))[0]!.chainTipId!)!.status = 'Paid';
    await reconcile({ db, chain });
    expect(await statesOf(db, id)).toEqual(['paid']);
  });

  test('a ledger record that disagrees about the money is reported, not copied', async () => {
    const id = await pay('/tip @ada 5');
    const onChain = ledger.tips.get((await tipsOf(db, id))[0]!.chainTipId!)!;
    Object.assign(onChain, { status: 'Paid', amount: 1n });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    await reconcile({ db, chain });
    expect(errors).toHaveBeenCalledWith(expect.stringContaining("doesn't match"));
    errors.mockRestore();
    expect(await statesOf(db, id)).toEqual(['held']);
  });
});

describe('prices', () => {
  const PRICE = 11028243092299n; // $0.1102, as Reflector gave it on 28 December 2026.
  const centsOf = async (id: string) => (await tipsOf(db, id))[0]!.usdCents;

  test('cents are rounded down without floating point', () => {
    expect(toCents(50_000_000n, PRICE)).toBe(55n);
    expect(toCents(100_000n, 10n ** 14n)).toBe(1n);
    expect(toCents(99_999n, 10n ** 14n)).toBe(0n);
  });

  test('a fresh price is recorded once', async () => {
    const id = await pay('/tip @ada 5');
    const [tip] = await tipsOf(db, id);
    chain.getPrice = async () => ({ price: PRICE, at: new Date() });
    await priceTip({ db, chain }, tip!.id);
    chain.getPrice = async () => ({ price: PRICE * 2n, at: new Date() });
    await priceTip({ db, chain }, tip!.id);
    expect(await centsOf(id)).toBe(55n);
  });

  test.each([
    ['missing', async () => null],
    ['over an hour old', async () => ({ price: PRICE, at: new Date(Date.now() - 3_660_000) })],
    ['unreachable', () => Promise.reject(new Error('oracle is down'))],
  ])('a price that is %s leaves the paid tip alone', async (_name, getPrice) => {
    const id = await pay('/tip @ada 5');
    chain.getPrice = getPrice;
    await expect(priceTip({ db, chain }, (await tipsOf(db, id))[0]!.id)).rejects.toThrow();
    expect(await statesOf(db, id)).toEqual(['held']);
    expect(await centsOf(id)).toBeNull();
  });
});

describe('upkeep', () => {
  const age = (interval: string) =>
    db.update(tips).set({ createdAt: sql`now() - ${interval}::interval` });

  test('a waiting tip continues when a Tab opens', async () => {
    await db.delete(tabs);
    const id = await comment(db, repo, '/tip team 10');
    await expireWaiting(db, 'testnet');
    expect(await statesOf(db, id)).toEqual(Array(3).fill('awaiting_tab'));
    await openTab(db);
    await expireWaiting(db, 'testnet');
    expect(await statesOf(db, id)).toEqual(Array(3).fill('submitting'));
    expect(await db.$count(jobs, eq(jobs.kind, 'submit_tip'))).toBe(1);
  });

  test('without one it is cancelled after 24 hours', async () => {
    await db.delete(tabs);
    const id = await comment(db, repo, '/tip @ada 5');
    await age('23 hours 59 minutes');
    await expireWaiting(db, 'testnet');
    expect(await statesOf(db, id)).toEqual(['awaiting_tab']);
    await age('24 hours 1 minute');
    await expireWaiting(db, 'testnet');
    expect(await statesOf(db, id)).toEqual(['WaitedTooLong']);
  });

  test('only expired tips with a refund address are refunded', async () => {
    const ids: string[] = [];
    for (const [amount, expired, refundTo] of [
      ...([[1, true, 'mina-wallet'] as const, [2, false, 'mina-wallet'] as const] as const),
      [3, true, null] as const,
    ]) {
      const [tip] = await tipsOf(db, await pay(`/tip @ada ${amount}`));
      ids.push(tip!.chainTipId!);
      Object.assign(ledger.tips.get(tip!.chainTipId!)!, { refundTo });
      const expiresAt = new Date(Date.now() + (expired ? -1000 : 60_000));
      await db.update(tips).set({ expiresAt }).where(eq(tips.id, tip!.id));
    }
    const refunded: string[] = [];
    chain.refund = ((id: string) => (refunded.push(id), [])) as unknown as Chain['refund'];
    await refundExpired({ db, chain });
    expect(refunded).toEqual([ids[0]]);
  });

  test('storage is extended for held tips and linked wallets until nothing is due', async () => {
    const id = await pay('/tip @ada 5');
    await db
      .insert(walletLinks)
      .values({ network: 'testnet', githubId: people.tunde.id, address: 'tunde-wallet' });
    const asked: unknown[] = [];
    chain.prepareExtension = async (tipIds, githubIds) => {
      asked.push([tipIds, githubIds]);
      return asked.length === 1 ? chain.prepare([] as never) : null;
    };
    await extendStorage({ db, chain });
    const [tip] = await tipsOf(db, id);
    expect(asked).toEqual(Array(2).fill([[tip!.chainTipId], [people.tunde.id]]));
  });
});
