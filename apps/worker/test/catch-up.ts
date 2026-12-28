/**
 * Sends deposits of every kind to a deposit account on testnet while no worker is running. Then it
 * starts the real worker, kills it, makes it forget its position, starts it again, and counts what
 * the contract paid. Each deposit must have made exactly one tip.
 *
 *   pnpm test:deposits
 *
 * Needs Docker for a throwaway Postgres. No keys are kept.
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import { openChain, type Chain } from '@commend/core/chain';
import { createQrTip, muxedAddress } from '@commend/core/deposits';
import { UNIT } from '@commend/core/money';
import { loadNetworks } from '@commend/core/networks';
import {
  cursors,
  depositRequests,
  deposits,
  installations,
  repos,
  tips,
} from '@commend/core/schema';
import { parseThreadUrl } from '@commend/core/web-tips';
import { fakeGitHub, people, sampleRepo } from '@commend/fixtures/github';
import {
  Account,
  Address,
  Asset,
  Contract,
  Keypair,
  Memo,
  nativeToScVal,
  Operation,
  rpc,
  TransactionBuilder,
  type xdr,
} from '@stellar/stellar-sdk';
import { eq, like } from 'drizzle-orm';
import startPostgres, { createTestDb } from '../../../packages/core/test/postgres.ts';
import { openTestnet } from '../testnet.ts';

const { testnet: network } = loadNetworks(process.env);
const xlm = network.currencies[0]!;
const setup = openTestnet(network);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** One transaction with a memo, from someone's own wallet. */
async function send(payer: Keypair, operation: xdr.Operation, memo: string | null) {
  const { server } = setup;
  const source = await server.getAccount(payer.publicKey());
  const builder = new TransactionBuilder(new Account(payer.publicKey(), source.sequenceNumber()), {
    ...{ fee: '100000', networkPassphrase: network.passphrase },
  })
    .addOperation(operation)
    .setTimeout(60);
  if (memo) builder.addMemo(Memo.id(memo));
  let transaction = builder.build();
  if (transaction.operations[0]!.type === 'invokeHostFunction') {
    const simulation = await server.simulateTransaction(transaction);
    if (rpc.Api.isSimulationError(simulation)) throw new Error(simulation.error);
    transaction = rpc.assembleTransaction(transaction, simulation).build();
  }
  transaction.sign(payer);
  const { hash, status, errorResult } = await server.sendTransaction(transaction);
  if (status === 'ERROR') throw new Error(`Not accepted: ${errorResult?.result.type}`);
  const result = await server.pollTransaction(hash, { attempts: 40 });
  if (result.status !== 'SUCCESS') throw new Error(`${hash}: ${result.status}`);
  return hash;
}

const [operator, deposit, wallet] = [Keypair.random(), Keypair.random(), Keypair.random()];
const to = deposit.publicKey();
const amount = '5';
const native = Asset.native();
const payment = (destination: string) => Operation.payment({ asset: native, amount, destination });
/** Each gives an operation and the transaction's memo. */
const KINDS: Record<string, (from: string, memo: string) => [xdr.Operation, string | null]> = {
  payment: (_from, memo) => [payment(to), memo],
  'path payment, exact receive': (_from, memo) => [
    Operation.pathPaymentStrictReceive({
      ...{ sendAsset: native, sendMax: amount, destination: to },
      ...{ destAsset: native, destAmount: amount, path: [] },
    }),
    memo,
  ],
  'path payment, exact send': (_from, memo) => [
    Operation.pathPaymentStrictSend({
      ...{ sendAsset: native, sendAmount: amount, destination: to },
      ...{ destAsset: native, destMin: amount, path: [] },
    }),
    memo,
  ],
  'payment to the address code': (_from, memo) => [payment(muxedAddress(to, memo)), null],
  // Contract calls can't have a memo.
  'contract transfer': (from, memo) => [
    new Contract(xlm.token).call(
      'transfer',
      ...[from, muxedAddress(to, memo)].map((each) => new Address(each).toScVal()),
      nativeToScVal(5n * UNIT, { type: 'i128' }),
    ),
    null,
  ],
  'payment without a memo': () => [payment(to), null],
};

const stopPostgres = await startPostgres();
const db = await createTestDb();
const children: ReturnType<typeof spawn>[] = [];
try {
  const payers = Object.keys(KINDS).map(() => Keypair.random());
  await Promise.all(
    [operator, deposit, wallet, ...payers].map((key) => setup.fund(key.publicKey())),
  );
  const contractId = await setup.deploy(operator, operator.publicKey());
  await setup.list(contractId, operator, xlm);
  await setup.linkWallet(contractId, operator, people.tunde.id, wallet);
  const chain = openChain(network, contractId, operator, deposit);
  const { installationId, owner } = sampleRepo;
  await db
    .insert(installations)
    .values({ githubInstallationId: installationId, accountLogin: owner });
  await db.insert(repos).values({ ...sampleRepo, isPrivate: false });

  console.log('No worker is running. Sending one deposit of each kind:');
  const sent = await Promise.all(
    Object.entries(KINDS).map(async ([kind, build], index) => {
      const tipId = await createQrTip({ db, chain }, fakeGitHub(), null, {
        thread: parseThreadUrl('https://github.com/mina/centre-court/pull/42')!,
        ...{ receiver: 'tunde', currency: 'XLM', amount: 5n * UNIT, note: null, hidden: true },
        refundAddress: null,
      });
      const [request] = await db
        .select()
        .from(depositRequests)
        .where(eq(depositRequests.tipId, tipId));
      const payer = payers[index]!;
      const [operation, memo] = build(payer.publicKey(), request!.memo);
      return { kind, tipId, hash: await send(payer, operation, memo) };
    }),
  );
  for (const { kind, hash } of sent) console.log(`  ${kind.padEnd(30)}${hash}`);
  console.log(`Recorded so far: ${await db.$count(deposits)}`);

  const env = {
    ...process.env,
    ...{ DEMO: '', APP_URL: 'http://localhost:3000', TESTNET_CONTRACT_ID: contractId },
    DATABASE_URL: `${process.env.TEST_POSTGRES}/${db.$client.options.database}`,
    ...{ TESTNET_OPERATOR_SECRET: operator.secret(), TESTNET_DEPOSIT_SECRET: deposit.secret() },
  };
  const start = () => {
    const main = join(import.meta.dirname, '../main.ts');
    const child = spawn(process.execPath, [main], { env, stdio: ['ignore', 'ignore', 'inherit'] });
    children.push(child);
    return child;
  };
  const expected = sent.length - 1;
  const first = start();
  const deadline = Date.now() + 120_000;
  while ((await db.$count(tips, eq(tips.state, 'paid'))) < expected) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for the tips');
    await sleep(500);
  }
  first.kill('SIGKILL');
  await once(first, 'exit');
  await db.delete(cursors).where(like(cursors.stream, 'deposits:%'));
  console.log('Worker started, all paid. Killed it, erased its position, and started it again');
  const second = start();
  while ((await db.$count(cursors, like(cursors.stream, 'deposits:%'))) === 0) await sleep(500);
  // Long enough to pay again, if it were going to.
  await sleep(10_000);
  second.kill('SIGTERM');
  await once(second, 'exit');

  const events = [];
  for (let cursor: string | null = null, more = true; more;) {
    const page: Awaited<ReturnType<Chain['getEvents']>> = await chain.getEvents(cursor, 100);
    events.push(...page.events.filter(({ type }) => type === 'tip_sent'));
    ({ cursor, more } = page);
  }
  let isExact = events.length === expected;
  console.log('\nDeposit                       Tip               Payments  Transaction');
  for (const { kind, tipId } of sent) {
    const [tip] = await db.select().from(tips).where(eq(tips.id, tipId));
    const own = events.filter(({ topics }) => topics[0] === tip!.chainTipId);
    isExact &&= own.length === (tip!.state === 'paid' ? 1 : 0);
    console.log(
      `${kind.padEnd(30)}${tip!.state.padEnd(18)}${`${own.length}`.padEnd(10)}${own[0]?.txHash ?? ''}`,
    );
  }
  const unmatched = (await db.select().from(deposits)).filter((each) => !each.matchedTipId);
  console.log(`\nDeposits recorded: ${await db.$count(deposits)}, unmatched: ${unmatched.length}`);
  if (!isExact || unmatched.length !== 1) throw new Error('A deposit did not make exactly one tip');
  console.log('Every deposit with a memo made exactly one tip.');
} finally {
  for (const child of children) if (child.exitCode === null) child.kill('SIGKILL');
  await db.$client.end();
  stopPostgres();
}
