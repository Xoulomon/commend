/** Everything the worker does on one network, beside a twin of the same data on the other. The twin
 * has the same people, comment, memo, tip IDs and hashes, so any query that forgot its network would
 * change it. */
import { openChains, type Chain, type ChainEvent } from '@commend/core/chain';
import type { Db } from '@commend/core/db';
import { commentTipId, depositNonce } from '@commend/core/ids';
import { loadNetworks, NETWORK_NAMES, type NetworkName } from '@commend/core/networks';
import {
  chainEvents,
  commands,
  cursors,
  depositRequests,
  deposits,
  jobs,
  sponsorships,
  submissions,
  tabs,
  tips,
  walletLinks,
} from '@commend/core/schema';
import { acceptSigned, prepareSponsorship } from '@commend/core/wallet-transactions';
import { people } from '@commend/fixtures/github';
import { Account, Asset, Keypair, Operation, TransactionBuilder } from '@stellar/stellar-sdk';
import { and, eq, sql } from 'drizzle-orm';
import { expect, onTestFinished, test } from 'vitest';
import { createTestDb } from '../../../packages/core/test/postgres.ts';
import { watchDeposits } from '../deposits.ts';
import { indexEvents, reconcile } from '../indexer.ts';
import { giveUpOnTips, resumeSubmissions, submitTips } from '../submitter.ts';
import { claimTips, expireWaiting, extendStorage, priceTip, refundExpired } from '../upkeep.ts';
import { DEPOSIT, FakeLedger, seed } from './setup.ts';

const HASH = 'ab'.repeat(32);
const MEMO = '123456789012';
const both = loadNetworks({
  TESTNET_CONTRACT_ID: loadNetworks({}).testnet.currencies[0]!.token,
  MAINNET_RPC_URL: 'http://127.0.0.1:9',
  MAINNET_HORIZON_URL: 'http://127.0.0.1:9',
  MAINNET_CONTRACT_ID: loadNetworks({}).testnet.currencies[1]!.token,
  MAINNET_OPERATOR_SECRET: 'x',
  MAINNET_DEPOSIT_SECRET: 'y',
});
const other = (name: NetworkName) => NETWORK_NAMES.find((each) => each !== name)!;

/** One row or more in every table that has a network, the same on both. */
async function fill(db: Db, network: NetworkName, repoId: string) {
  const { mina, tunde, ada } = people;
  await db.insert(tabs).values({
    ...{ network, githubId: mina.id, ownerAddress: 'mina-wallet', currency: 'XLM' },
    ...{ remaining: 10n ** 9n, liveUntilLedger: 10 ** 6 },
  });
  await db.insert(walletLinks).values({ network, githubId: ada.id, address: 'ada-wallet' });
  await db.insert(submissions).values({
    ...{ network, kind: 'claim', txHash: HASH, envelope: HASH, validUntil: new Date(0) },
  });
  await db
    .insert(cursors)
    .values({ network, stream: `deposits:${DEPOSIT}`, position: 'the beginning' });
  await db.insert(chainEvents).values({ network, eventId: '1', ledger: 1, type: 'x', data: {} });
  const [user] = await db.execute<{ id: string }>(sql`
    insert into users (github_id, login) values (${mina.id}, 'mina')
    on conflict (github_id) do update set login = 'mina' returning id`);
  const ids: Record<string, { command: string; tip: string }> = {};
  const states = ['submitting', 'held', 'awaiting_tab', 'awaiting_deposit', 'stuck'] as const;
  for (const [index, state] of states.entries()) {
    const isQr = state === 'awaiting_deposit';
    const [command] = await db
      .insert(commands)
      .values({
        ...{ network, repoId, threadNumber: 42, target: '@tunde', currency: 'XLM' },
        ...{ total: 10n ** 7n, source: isQr ? 'qr' : 'comment' },
        ...(isQr ? {} : { commentId: 1, commandIndex: index, tipperUserId: user!.id }),
      })
      .returning();
    const [tip] = await db
      .insert(tips)
      .values({
        ...{ network, commandId: command!.id, amount: 10n ** 7n },
        chainTipId: isQr ? null : `${index}${index}`.repeat(32),
        receiverGithubId: state === 'held' ? ada.id : tunde.id,
        state: state === 'stuck' ? 'submitting' : state,
        expiresAt: new Date(0),
      })
      .returning();
    if (isQr) {
      await db.insert(depositRequests).values({
        ...{ network, tipId: tip!.id, memo: MEMO, expectedAmount: 10n ** 7n },
        shownUntil: new Date(0),
      });
    }
    ids[state] = { command: command!.id, tip: tip!.id };
  }
  return ids;
}

/** Every row of one network, in every table that has that column. */
async function snapshot(db: Db, network: NetworkName) {
  const tables = await db.execute<{ name: string }>(sql`
    select table_name as name from information_schema.columns
    where table_schema = 'public' and column_name = 'network' and table_name <> 'repos' order by 1`);
  const rows: Record<string, unknown[]> = {};
  for (const { name } of tables) {
    const found = await db.execute<{ row: string }>(
      sql`select t::text as row from ${sql.identifier(name)} t where network = ${network}`,
    );
    rows[name] = found.map(({ row }) => row).sort();
  }
  return rows;
}

test.each(NETWORK_NAMES)('nothing the worker does on %s touches the other network', async (on) => {
  const db = await createTestDb();
  onTestFinished(() => db.$client.end());
  const repo = await seed(db, false);
  const mine = await fill(db, on, repo.id);
  const theirs = await fill(db, other(on), repo.id);
  const before = await snapshot(db, other(on));
  // The comparison means something only if each table has a row in it to damage.
  const empty = Object.entries(before).flatMap(([name, rows]) => (rows.length ? [] : [name]));
  expect(empty).toEqual(['deposits', 'sponsorships']);

  const ledger = new FakeLedger();
  const event: ChainEvent = {
    ...{ id: '2', ledger: 2, txHash: HASH, type: 'tip_claimed' },
    ...{ topics: ['11'.repeat(32), `${people.ada.id}`], fields: {} },
  };
  const { token } = both[on]!.currencies[0]!;
  const chain: Chain = {
    ...ledger.chain(),
    network: both[on]!,
    getEvents: async () => ({ events: [event], cursor: '2', more: false }),
    getPrice: async () => ({ price: 10n ** 13n, at: new Date() }),
    getWallet: async () => ({ address: 'new-wallet', relink: null }),
    getTab: async () => null,
    prepareExtension: async () => null,
    claim: () => [] as never,
    refund: () => [] as never,
  };
  const context = { db, chain };
  const tipId = '11'.repeat(32);
  ledger.tips.set(tipId, {
    ...{ receiver: people.ada.id, amount: 10n ** 7n, token, refundTo: 'mina-wallet' },
    ...{ expiresAt: new Date(0), status: 'Held' },
  });

  await resumeSubmissions(context);
  await submitTips(context, mine.submitting!.command);
  // Even a job that carries the wrong network pays nothing.
  await submitTips(context, theirs.submitting!.command);
  await giveUpOnTips(context, mine.stuck!.command);
  await priceTip(context, mine.submitting!.tip);
  await watchDeposits(context, async () => ({
    arrivals: [{ operationId: '5', memo: MEMO, currency: 'XLM', amount: 10n ** 7n }],
    ...{ cursor: '5', more: false },
  }));
  await claimTips(context, people.ada.id);
  await refundExpired(context);
  ledger.tips.set(tipId, { ...ledger.tips.get(tipId)!, status: 'Paid' });
  await indexEvents(context);
  await reconcile(context);
  await extendStorage(context);
  // Old enough for every time limit, on both networks.
  await db.execute(sql`update tips set created_at = now() - interval '3 days'
    where network = ${on}`);
  await expireWaiting(db, on);

  expect(await snapshot(db, other(on))).toEqual(before);
  // It did its work here, or the line above would prove nothing.
  const states = await db.select().from(tips).where(eq(tips.network, on));
  const stateOf = (id: string) => states.find((tip) => tip.id === id)!.state;
  expect(Object.values(mine).map(({ tip }) => stateOf(tip))).toEqual([
    ...['held', 'paid', 'cancelled', 'submitting', 'failed'],
  ]);
  expect(await db.$count(deposits, eq(deposits.network, on))).toBe(1);
  const queued = await db.select().from(jobs);
  expect(queued.filter(({ payload }) => payload.network === other(on))).toEqual([]);
  expect(await db.$count(walletLinks, eq(walletLinks.address, 'new-wallet'))).toBe(1);
  const open = and(eq(tabs.network, on), sql`${tabs.closedAt} is null`);
  expect(await db.$count(tabs, open)).toBe(0);
});

test('each network signs with its own keys, and a signature for one is refused by the other', async () => {
  const db = await createTestDb();
  onTestFinished(() => db.$client.end());
  const operators = [Keypair.random(), Keypair.random()];
  const [testnet, mainnet] = openChains(both, {
    TESTNET_OPERATOR_SECRET: operators[0]!.secret(),
    MAINNET_OPERATOR_SECRET: operators[1]!.secret(),
  });
  const wallet = Keypair.random();
  const build = (passphrase: string) =>
    new TransactionBuilder(new Account(wallet.publicKey(), '1'), {
      ...{ fee: '100', networkPassphrase: passphrase },
    })
      .addOperation(
        Operation.payment({
          ...{ asset: Asset.native(), amount: '1', destination: DEPOSIT },
        }),
      )
      .setTimebounds(0, 2_000_000_000)
      .build();
  const forTestnet = build(testnet!.network.passphrase);
  const envelope = forTestnet.toXdr();
  forTestnet.sign(wallet);
  const signed = forTestnet.toXdr();

  // The very same transaction has another hash there, so the signature fits only one network.
  expect(mainnet!.hashOf(signed)).not.toBe(testnet!.hashOf(signed));
  const signersOf = (chain: Chain, whose: Keypair) => {
    const done = TransactionBuilder.fromXdr(
      chain.complete(envelope, signed, wallet.publicKey(), 'signs'),
      chain.network.passphrase,
    );
    return done.signatures.some(({ signature }) => whose.verify(done.hash(), signature.toBytes()));
  };
  expect(signersOf(testnet!, operators[0]!)).toBe(true);
  expect(signersOf(testnet!, operators[1]!)).toBe(false);
  expect(() => mainnet!.complete(envelope, signed, wallet.publicKey(), 'signs')).toThrow(
    'BadSignature',
  );

  // The website prepared it for testnet, so sending it back to mainnet finds nothing.
  await db.insert(submissions).values({
    ...{ network: 'testnet', kind: 'open_tab', signer: wallet.publicKey(), envelope },
    ...{ txHash: testnet!.hashOf(envelope)!, validUntil: new Date(4e12), status: 'prepared' },
  });
  await expect(acceptSigned({ db, chain: mainnet! }, signed, 0n)).rejects.toMatchObject({
    code: 'NotPrepared',
  });
});

test('a sponsorship on testnet leaves the one on mainnet unused', async () => {
  const db = await createTestDb();
  onTestFinished(() => db.$client.end());
  const repo = await seed(db, false);
  for (const network of NETWORK_NAMES) await fill(db, network, repo.id);
  const { id: githubId } = people.ada;
  await db.insert(sponsorships).values({
    ...{ network: 'testnet', githubId, address: 'a', reserve: 15n * 10n ** 7n, txHash: HASH },
  });
  const sponsor = (network: NetworkName) => {
    const chain = {
      network: both[network]!,
      getHoldings: async () => null,
      prepareSponsorship: async () => ({ txHash: network, envelope: '', validUntil: new Date() }),
    } as Partial<Chain> as Chain;
    return prepareSponsorship({ db, chain }, githubId, 'wallet', [], 15n * 10n ** 7n);
  };
  await expect(sponsor('testnet')).rejects.toMatchObject({ code: 'AlreadySponsored' });
  await expect(sponsor('mainnet')).resolves.toMatchObject({ network: 'mainnet' });
});

test('tip IDs and QR nonces differ between networks', () => {
  expect(commentTipId('testnet', 1, 0, 2)).not.toBe(commentTipId('mainnet', 1, 0, 2));
  const secret = Buffer.alloc(32, 1);
  expect(depositNonce(secret, 'testnet', '5')).not.toBe(depositNonce(secret, 'mainnet', '5'));
});
