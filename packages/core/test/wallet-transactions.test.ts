import { fakeGitHub, people, samplePullRequest, sampleRepo } from '../../fixtures/github.ts';
import {
  Account,
  Asset,
  FeeBumpTransaction,
  Keypair,
  Operation,
  TransactionBuilder,
} from '@stellar/stellar-sdk';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { openChain, type Chain, type ChainTip } from '../chain.ts';
import type { Db } from '../db.ts';
import { loadNetworks } from '../networks.ts';
import { commands, installations, jobs, repos, submissions, tips } from '../schema.ts';
import {
  acceptSigned,
  checkPaidFees,
  checkWalletTransaction,
  prepareSponsorship,
  savePrepared,
  type WalletKind,
} from '../wallet-transactions.ts';
import { createWalletTip, parseThreadUrl } from '../web-tips.ts';
import { createTestDb } from './postgres.ts';

const { testnet } = loadNetworks({});
const LIMIT = 15n * 10n ** 7n;
const operator = Keypair.random();
const wallet = Keypair.random();
let db: Db;
/** The ledger, as far as these tests need one. */
let landed: Map<string, 'SUCCESS' | 'FAILED'>;
let onChain: Map<string, ChainTip>;
let sent: string[];
let closedAt: Date;
let chain: Chain;

const build = (source = wallet.publicKey(), amount = '1') =>
  new TransactionBuilder(new Account(source, '1'), {
    ...{ fee: '100', networkPassphrase: testnet.passphrase },
  })
    .addOperation(
      Operation.payment({ asset: Asset.native(), amount, destination: operator.publicKey() }),
    )
    .setTimeout(300)
    .build();
const preparedFrom = (transaction: ReturnType<typeof build>, seconds = 300) => ({
  txHash: Buffer.from(transaction.hash()).toString('hex'),
  envelope: transaction.toXdr(),
  validUntil: new Date(Date.now() + seconds * 1000),
});
function signed(envelope: string, key = wallet) {
  const transaction = TransactionBuilder.fromXdr(envelope, testnet.passphrase);
  transaction.sign(key);
  return transaction.toXdr();
}

beforeAll(async () => {
  db = await createTestDb();
});
afterAll(() => db.$client.end());
beforeEach(async () => {
  await db.execute(sql`truncate tips, commands, submissions, sponsorships, jobs cascade`);
  [landed, onChain, sent, closedAt] = [new Map(), new Map(), [], new Date()];
  const contractId = testnet.currencies[0]!.token;
  chain = {
    // Signatures are checked by the real code. Only the network is replaced.
    ...openChain(testnet, contractId, operator),
    pause: async () => {},
    send: async (envelope) => {
      sent.push(envelope);
      return { status: 'PENDING', reason: null };
    },
    getTransaction: async (hash) => {
      const status = landed.get(hash);
      return status ? { status, ledger: 7 } : { status: 'NOT_FOUND', closedAt };
    },
    getTips: async (ids) => new Map([...onChain].filter(([id]) => ids.includes(id))),
    getTab: async () => null,
    getWallet: async () => null,
    getHoldings: async () => null,
    prepareForWallet: async (source) => preparedFrom(build(source, `${sent.length + 1}`)),
    prepareSponsorship: async (source) => preparedFrom(build(source, '7')),
    readSponsorship: () => ({ isNew: true, lines: 0 }),
  } as Chain;
});
const context = () => ({ db, chain });
const prepare = (kind: WalletKind = 'open_tab', seconds = 300, transaction = build()) =>
  savePrepared(
    ...([db, { chain }, kind, wallet.publicKey(), people.kofi.id] as const),
    preparedFrom(transaction, seconds),
  );
const rowOf = async (id: string) =>
  (await db.select().from(submissions).where(eq(submissions.id, id)))[0]!;

test('only what the server prepared is accepted', async () => {
  const stranger = signed(build(wallet.publicKey(), '999').toXdr());
  for (const envelope of [stranger, 'not a transaction', '']) {
    await expect(acceptSigned(context(), envelope, LIMIT)).rejects.toMatchObject({
      code: 'NotPrepared',
    });
  }
  // The worker's own transactions aren't for anyone to send either.
  const own = preparedFrom(build(operator.publicKey()));
  await db.insert(submissions).values({ network: 'testnet', kind: 'tip', ...own });
  await expect(acceptSigned(context(), signed(own.envelope), LIMIT)).rejects.toMatchObject({
    code: 'NotPrepared',
  });
  expect(sent).toEqual([]);
});

test('it needs the signature of the wallet it was prepared for, in time', async () => {
  const { id, envelope } = await prepare();
  for (const wrong of [envelope, signed(envelope, Keypair.random())]) {
    await expect(acceptSigned(context(), wrong, LIMIT)).rejects.toMatchObject({
      code: 'BadSignature',
    });
  }
  expect((await rowOf(id)).status).toBe('prepared');
  await db.delete(submissions);
  const late = await prepare('open_tab', -1);
  await expect(acceptSigned(context(), signed(late.envelope), LIMIT)).rejects.toMatchObject({
    code: 'TooLate',
  });
});

test('cancelling and trying again gives the same transaction, not an error', async () => {
  // Its expiry is in whole seconds, so building it twice could give two different ones.
  const same = build();
  const again = () => prepare('open_tab', 300, same);
  const first = await again();
  expect((await again()).id).toBe(first.id);
  await acceptSigned(context(), signed(first.envelope), LIMIT);
  await expect(again()).rejects.toMatchObject({ code: 'AlreadySent' });
});

test('the operator pays the fee only where that was agreed', async () => {
  const link = await prepare('link_wallet');
  const { envelope } = await acceptSigned(context(), signed(link.envelope), LIMIT);
  const paid = TransactionBuilder.fromXdr(envelope, testnet.passphrase);
  expect(paid).toBeInstanceOf(FeeBumpTransaction);
  expect((paid as FeeBumpTransaction).feeSource).toBe(operator.publicKey());

  await db.delete(submissions);
  const tab = await prepare('open_tab');
  const accepted = await acceptSigned(context(), signed(tab.envelope), LIMIT);
  const own = TransactionBuilder.fromXdr(accepted.envelope, testnet.passphrase);
  expect(own).not.toBeInstanceOf(FeeBumpTransaction);
  expect(own.signatures).toHaveLength(1);
});

test('it is saved before it is sent, and accepting it twice changes nothing', async () => {
  const { id, envelope } = await prepare();
  const both = await Promise.all([
    acceptSigned(context(), signed(envelope), LIMIT),
    acceptSigned(context(), signed(envelope), LIMIT),
  ]);
  expect(both.map((each) => each.id)).toEqual([id, id]);
  expect(await rowOf(id)).toMatchObject({ status: 'pending', envelope: both[0]!.envelope });
  expect(sent).toEqual([]);
});

test('after a crash the saved transaction is sent again, then recorded once', async () => {
  const { id, envelope, txHash } = await prepare('link_wallet');
  await acceptSigned(context(), signed(envelope), LIMIT);
  const saved = await rowOf(id);
  expect(await checkWalletTransaction(context(), saved)).toMatchObject({ status: 'pending' });
  expect(sent).toEqual([saved.envelope]);
  landed.set(txHash, 'SUCCESS');
  // The website and the worker, looking at the same moment.
  await Promise.all([
    checkWalletTransaction(context(), saved),
    checkWalletTransaction(context(), saved),
  ]);
  expect(await rowOf(id)).toMatchObject({ status: 'succeeded', ledger: 7 });
  expect((await db.select().from(jobs)).map(({ kind }) => kind)).toEqual(['claim_tips']);
});

test('only its time limit makes a missing transaction a failed one', async () => {
  const { id, envelope } = await prepare();
  await acceptSigned(context(), signed(envelope), LIMIT);
  const saved = await rowOf(id);
  closedAt = saved.validUntil;
  expect((await checkWalletTransaction(context(), saved)).status).toBe('pending');
  closedAt = new Date(saved.validUntil.getTime() + 1);
  expect((await checkWalletTransaction(context(), saved)).status).toBe('failed');
});

test('ten paid changes a day, and not one more', async () => {
  for (let index = 0; index < 10; index++) {
    await expect(checkPaidFees(context(), people.kofi.id)).resolves.toBeUndefined();
    const transaction = preparedFrom(build(wallet.publicKey(), `${index + 1}`));
    const { id } = await savePrepared(
      ...([db, { chain }, 'link_wallet', wallet.publicKey(), people.kofi.id] as const),
      transaction,
    );
    await db.update(submissions).set({ status: 'succeeded' }).where(eq(submissions.id, id));
  }
  await expect(checkPaidFees(context(), people.kofi.id)).rejects.toMatchObject({
    code: 'TooManyChanges',
  });
  await expect(checkPaidFees(context(), people.ada.id)).resolves.toBeUndefined();
});

const tipFromWallet = (over: object = {}) =>
  createWalletTip(context(), fakeGitHub(), null, {
    thread: { owner: sampleRepo.owner, name: sampleRepo.name, number: samplePullRequest },
    ...{ receiver: 'kofi', currency: 'XLM', amount: 10n ** 7n, note: null, hidden: false },
    ...{ wallet: wallet.publicKey(), ...over },
  });
async function seedRepo() {
  const { installationId, owner } = sampleRepo;
  await db
    .insert(installations)
    .values({ githubInstallationId: installationId, accountLogin: owner })
    .onConflictDoNothing();
  await db
    .insert(repos)
    .values({ ...sampleRepo, isPrivate: false })
    .onConflictDoNothing();
}

test('a new wallet is set up once per person, and only for a waiting tip', async () => {
  await seedRepo();
  const ask = () => prepareSponsorship(context(), people.kofi.id, wallet.publicKey(), [], LIMIT);
  await expect(ask()).rejects.toMatchObject({ code: 'NothingWaiting' });
  const { tipId } = await tipFromWallet();
  await db.update(tips).set({ state: 'held' }).where(eq(tips.id, tipId));
  await expect(
    prepareSponsorship(context(), people.kofi.id, wallet.publicKey(), [], 9_999_999n),
  ).rejects.toMatchObject({ code: 'SponsorLimit' });

  const first = await ask();
  await acceptSigned(context(), signed(first.envelope), LIMIT);
  await expect(ask()).rejects.toMatchObject({ code: 'AlreadySponsored' });
  // The first one never landed, so the person may try again.
  closedAt = new Date(first.validUntil.getTime() + 1);
  await checkWalletTransaction(context(), await rowOf(first.id));
  await db.delete(submissions).where(eq(submissions.id, first.id));
  await expect(ask()).resolves.toMatchObject({ status: 'prepared' });
});

test('a tip from a wallet is paid only once the ledger says so', async () => {
  await seedRepo();
  const { tipId, submission } = await tipFromWallet();
  const read = async () => (await db.select().from(tips).where(eq(tips.id, tipId)))[0]!;
  expect((await read()).state).toBe('awaiting_signature');
  await acceptSigned(context(), signed(submission.envelope), LIMIT);
  await checkWalletTransaction(context(), await rowOf(submission.id));
  const tip = await read();
  expect(tip.state).toBe('submitting');

  landed.set(submission.txHash, 'SUCCESS');
  onChain.set(tip.chainTipId!, {
    ...{ receiver: people.kofi.id, amount: 10n ** 7n, token: testnet.currencies[0]!.token },
    ...{ refundTo: wallet.publicKey(), expiresAt: new Date(), status: 'Held' },
  });
  await checkWalletTransaction(context(), await rowOf(submission.id));
  expect((await read()).state).toBe('held');
});

test('a hidden tip never stores who sent it', async () => {
  await seedRepo();
  const [tipper] = await db.query.users.findMany({ limit: 1 });
  const { tipId } = await createWalletTip(context(), fakeGitHub(), tipper ?? null, {
    thread: { owner: sampleRepo.owner, name: sampleRepo.name, number: samplePullRequest },
    ...{ receiver: 'ada', currency: 'XLM', amount: 10n ** 7n, note: null, hidden: true },
    wallet: wallet.publicKey(),
  });
  const [tip] = await db.select().from(tips).where(eq(tips.id, tipId));
  expect(tip).toMatchObject({ tipperUserId: null, hidden: true });
  const [command] = await db.select().from(commands).where(eq(commands.id, tip!.commandId));
  expect(command!.tipperUserId).toBeNull();
});

test('a tip needs a public thread with Commend and someone who worked on it', async () => {
  await seedRepo();
  await expect(tipFromWallet({ receiver: 'bob' })).rejects.toMatchObject({
    code: 'NotAContributor',
  });
  await db.update(repos).set({ isPrivate: true });
  await expect(tipFromWallet()).rejects.toMatchObject({ code: 'NoSuchThread' });
  await db.update(repos).set({ isPrivate: false, installationId: null });
  await expect(tipFromWallet()).rejects.toMatchObject({ code: 'NoSuchThread' });
  await db.update(repos).set({ installationId: sampleRepo.installationId });
});

test('only links to GitHub threads are read', () => {
  const thread = { owner: 'mina', name: 'centre-court', number: 42 };
  expect(parseThreadUrl(' https://github.com/mina/centre-court/pull/42#issue-1 ')).toEqual(thread);
  expect(parseThreadUrl('github.com/mina/centre-court/issues/42')).toEqual(thread);
  for (const wrong of [
    'https://github.com.evil.example/mina/centre-court/pull/42',
    'https://evil.example/github.com/mina/centre-court/pull/42',
    'https://github.com/mina/centre-court',
    'https://github.com/mina/centre-court/pull/42x',
    'javascript:alert(1)',
  ]) {
    expect(parseThreadUrl(wrong)).toBeNull();
  }
});
