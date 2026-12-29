/** What the review of 29 December 2026 found, by its number there. */
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  Account,
  Address,
  Asset,
  Keypair,
  Operation,
  SorobanDataBuilder,
  Transaction,
  TransactionBuilder,
  inspectAuthEntry,
  nativeToScVal,
  xdr,
} from '@stellar/stellar-sdk';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, onTestFinished, test } from 'vitest';
import { fakeGitHub, people, sampleRepo } from '../../fixtures/github.ts';
import { readBoard } from '../boards.ts';
import { openChain } from '../chain.ts';
import { receiveComment, verifyCommand } from '../commands.ts';
import type { Db } from '../db.ts';
import { loadNetworks } from '../networks.ts';
import { commands, installations, repos, submissions, tips, users } from '../schema.ts';
import { acceptSigned, checkPaidFees, savePrepared } from '../wallet-transactions.ts';
import { processWebhook, storeDelivery } from '../webhooks.ts';
import { createTestDb } from './postgres.ts';

const networks = loadNetworks({});
const { testnet } = networks;
const contractId = testnet.currencies[0]!.token;
let db: Db;
let repo: typeof repos.$inferSelect;

beforeAll(async () => {
  db = await createTestDb();
  const { installationId, owner } = sampleRepo;
  await db
    .insert(installations)
    .values({ githubInstallationId: installationId, accountLogin: owner });
  [repo] = (await db
    .insert(repos)
    .values({ ...sampleRepo, isPrivate: false })
    .returning()) as [typeof repos.$inferSelect];
});
afterAll(() => db.$client.end());

/** An RPC server on which every account exists. It hands back the authorisations that a call brings,
 * as the real one does (seen on testnet on 29 December 2026). */
async function echoingRpc() {
  const answer = (method: string, params: { keys: string[]; transaction: string }) => {
    const latest = { latestLedger: 1000, latestLedgerCloseTime: '1798000000' };
    if (method === 'getTransaction') {
      return { status: 'NOT_FOUND', ...latest, oldestLedger: 1, oldestLedgerCloseTime: '1' };
    }
    if (method === 'getLedgerEntries') {
      const entries = params.keys.map((key) => {
        const wanted = xdr.LedgerKey.fromXdr(key, 'base64');
        if (wanted.type !== 'account') throw new Error('Only accounts here');
        const entry = new xdr.AccountEntry({
          ...{ accountId: wanted.value.accountId, balance: 10n ** 9n, seqNum: 1n },
          ...{ numSubEntries: 0, inflationDest: null, flags: 0, homeDomain: '', signers: [] },
          ...{ thresholds: Buffer.from([1, 0, 0, 0]), ext: xdr.AccountEntryExt.v0() },
        });
        const data = xdr.LedgerEntryData.account(entry).toXdr('base64');
        return { key, xdr: data, lastModifiedLedgerSeq: 1 };
      });
      return { entries, latestLedger: 1000 };
    }
    const sent = TransactionBuilder.fromXdr(params.transaction, testnet.passphrase) as Transaction;
    const [call] = sent.operations;
    const auth = call?.type === 'invokeHostFunction' ? (call.auth ?? []) : [];
    return {
      ...{ latestLedger: 1000, minResourceFee: '100', events: [] },
      transactionData: new SorobanDataBuilder().build().toXdr('base64'),
      results: [
        {
          auth: auth.map((each) => each.toXdr('base64')),
          xdr: xdr.ScVal.scvVoid().toXdr('base64'),
        },
      ],
    };
  };
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      const { id, method, params } = JSON.parse(body);
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ jsonrpc: '2.0', id, result: answer(method, params) }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  onTestFinished(() => void server.close());
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

test('1. nobody can make the operator sign a call of their own', async () => {
  const operator = Keypair.random();
  const attacker = Keypair.random().publicKey();
  const chain = openChain({ ...testnet, rpcUrl: await echoingRpc() }, contractId, operator);
  const victimId = 4242;
  const forged = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: new Address(operator.publicKey()).toScAddress(),
        ...{ nonce: 7n, signatureExpirationLedger: 0, signature: xdr.ScVal.scvVoid() },
      }),
    ),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        new xdr.InvokeContractArgs({
          contractAddress: new Address(contractId).toScAddress(),
          functionName: 'link_wallet',
          args: [nativeToScVal(victimId, { type: 'u64' }), new Address(attacker).toScVal()],
        }),
      ),
      subInvocations: [],
    }),
  });
  // The body of POST /api/testnet/wallet/prepare with the action "change".
  const proof = { auth: [forged.toXdr('base64')], until: 0, signature: 'AA==' };
  const operation = chain.changeWallet(people.kofi.id, attacker);
  const answer = await chain
    .withNewWallet(operation, attacker, proof)
    .then((signed) => chain.prepareForWallet(attacker, signed))
    .catch(() => null);

  const auth = (envelope: string) => {
    const [call] = (TransactionBuilder.fromXdr(envelope, testnet.passphrase) as Transaction)
      .operations;
    return call?.type === 'invokeHostFunction' ? (call.auth ?? []) : [];
  };
  const signedByOperator = (answer ? auth(answer.envelope) : []).flatMap((entry) => {
    const { credentials } = entry;
    if (inspectAuthEntry(entry).address !== operator.publicKey()) return [];
    if (credentials.type !== 'sorobanCredentialsAddress') return [];
    return credentials.value.signature.type === 'scvVec' ? ['link_wallet(4242, attacker)'] : [];
  });
  expect(signedByOperator).toEqual([]);
});

test('5. ten paid wallet changes a day hold for those prepared before the first was sent', async () => {
  const operator = Keypair.random();
  const chain = openChain(testnet, contractId, operator);
  const context = { db, chain };
  const ready = [];
  for (let index = 0; index < 11; index++) {
    const wallet = Keypair.random();
    const transaction = new TransactionBuilder(new Account(wallet.publicKey(), '1'), {
      ...{ fee: '100', networkPassphrase: testnet.passphrase },
    })
      .addOperation(
        Operation.payment({
          ...{ asset: Asset.native(), amount: '1', destination: operator.publicKey() },
        }),
      )
      .setTimeout(300)
      .build();
    // What the endpoint does before each answer.
    await checkPaidFees(context, people.kofi.id);
    await savePrepared(db, context, 'link_wallet', wallet.publicKey(), people.kofi.id, {
      txHash: Buffer.from(transaction.hash()).toString('hex'),
      ...{ envelope: transaction.toXdr(), validUntil: new Date(Date.now() + 300_000) },
    });
    transaction.sign(wallet);
    ready.push(transaction.toXdr());
  }
  for (const envelope of ready) await acceptSigned(context, envelope, 0n).catch(() => null);
  const paidFor = and(eq(submissions.kind, 'link_wallet'), eq(submissions.status, 'pending'));
  expect(await db.$count(submissions, paidFor)).toBeLessThanOrEqual(10);
});

test('6. a repository leaves the boards when its installation is suspended', async () => {
  const [mina] = await db
    .insert(users)
    .values({ githubId: people.mina.id, login: 'mina' })
    .onConflictDoUpdate({ target: users.githubId, set: { login: 'mina' } })
    .returning();
  const [command] = await db
    .insert(commands)
    .values({
      ...{ network: 'testnet', source: 'comment', commentId: 1, commandIndex: 0 },
      ...{ repoId: repo.id, threadNumber: 42, target: '@tunde', tipperUserId: mina!.id },
      ...{ currency: 'XLM', total: 10n ** 7n },
    })
    .returning();
  await db.insert(tips).values({
    ...{ network: 'testnet', commandId: command!.id, tipperUserId: mina!.id, state: 'paid' },
    ...{ receiverGithubId: people.tunde.id, amount: 10n ** 7n },
  });
  await storeDelivery(db, 'suspend', 'installation', {
    action: 'suspend',
    installation: { id: sampleRepo.installationId, account: { login: sampleRepo.owner } },
  });
  await processWebhook(db, fakeGitHub(), networks, 'suspend');
  // From here GitHub sends nothing, not even that the repository became private.
  const { rows } = await readBoard(
    db,
    'testnet',
    {
      ...{ board: 'repositories', sort: 'tippers', days: null },
      ...{ currency: null, owner: null, search: null },
    },
    { limit: 10 },
  );
  expect(rows.map(({ name }) => name)).toEqual([]);

  // It became private meanwhile. Coming back must not show it, even for a moment.
  const github = { ...fakeGitHub(), getRepo: async () => ({ ...now, isPrivate: true }) };
  const now = { owner: sampleRepo.owner, name: 'secret' };
  await storeDelivery(db, 'unsuspend', 'installation', {
    action: 'unsuspend',
    installation: { id: sampleRepo.installationId, account: { login: sampleRepo.owner } },
  });
  await processWebhook(db, github, networks, 'unsuspend');
  const [after] = await db.select().from(repos).where(eq(repos.id, repo.id));
  expect(after).toMatchObject({ name: 'secret', isPrivate: true });
  const [installation] = await db.select().from(installations);
  expect(installation!.suspendedAt).toBeNull();
});

test('8. twenty commands an hour, also when the last comment holds three', async () => {
  await db.execute(sql`truncate tips, commands cascade`);
  const github = fakeGitHub();
  const send = (id: number, body: string) =>
    receiveComment(db, networks, repo, {
      id,
      body,
      author: people.mina,
      threadNumber: 42,
      writtenAt: new Date(),
    });
  // Someone who doesn't exist, so that only the hourly limit is at work here.
  for (let id = 1; id <= 19; id++) await send(id, '/tip @nobody 1');
  await send(20, '/tip @nobody 1\n/tip @nobody 1\n/tip @nobody 1');
  const all = await db.select().from(commands);
  for (const { id } of all) await verifyCommand(db, github, id);
  const codes = (await db.select().from(commands)).map(({ errorCode }) => errorCode);
  expect(codes).toHaveLength(22);
  expect(codes.filter((code) => code !== 'RateLimited').length).toBeLessThanOrEqual(20);
});
