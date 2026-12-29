/**
 * Kills a real worker (SIGKILL) at each step of "Sending exactly once" in PRD section 7, starts the
 * normal worker again, and counts the payments on testnet. Each must be exactly 1.
 *
 *   pnpm test:crash
 *
 * Needs Docker for a throwaway Postgres. Every case has its own database, accounts and contract, so
 * they run at the same time. No keys are kept.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import { Keypair } from '@stellar/stellar-sdk';
import { eq } from 'drizzle-orm';
import { openTestnet } from '../testnet.ts';
import { runWorker } from '../worker.ts';
import { openChain, type Chain } from '@commend/core/chain';
import { receiveComment, verifyCommand } from '@commend/core/commands';
import { connect } from '@commend/core/db';
import { UNIT } from '@commend/core/money';
import { loadNetworks } from '@commend/core/networks';
import {
  commands,
  installations,
  jobs,
  repos,
  submissions,
  tabs,
  tips,
} from '@commend/core/schema';
import startPostgres, { createTestDb } from '../../../packages/core/test/postgres.ts';
import { fakeGitHub, people, samplePullRequest, sampleRepo } from '@commend/fixtures/github';

const TIP = 5n * UNIT;
const BUDGET = 200n * UNIT;

const die = (): never => {
  process.kill(process.pid, 'SIGKILL');
  throw new Error('unreachable');
};
/** Lets a call finish, then dies before anyone sees the answer. */
const dieAfter =
  <A extends unknown[], R>(call: (...args: A) => Promise<R>) =>
  async (...args: A): Promise<R> => {
    await call(...args);
    return die();
  };

const STOPS: Record<string, ((chain: Chain) => Partial<Chain>) | null> = {
  '1: lock taken, nothing built': () => ({ prepare: async () => die() }),
  '2: signed, not saved': (chain) => ({ prepare: dieAfter(chain.prepare) }),
  '3: saved, not sent': () => ({ send: async () => die() }),
  '4: sent, no answer seen': (chain) => ({ send: dieAfter(chain.send) }),
  '4: confirmed, not recorded': (chain) => ({
    getTransaction: async (hash) => {
      const result = await chain.getTransaction(hash);
      return result.status === 'SUCCESS' ? die() : result;
    },
  }),
  // Killed from outside, as soon as the result is in the database.
  '5: recorded': null,
};

const { testnet: network } = loadNetworks(process.env);

/** The worker that will be killed: the real one, with a trap in its connection to Stellar. */
async function doomedWorker(stop: string) {
  const operator = Keypair.fromSecret(process.env.TESTNET_OPERATOR_SECRET!);
  const chain = openChain(network, network.contractId!, operator);
  const chains = [{ ...chain, ...STOPS[stop]?.(chain) }];
  const { signal } = new AbortController();
  await runWorker({
    ...{ db: connect(process.env.DATABASE_URL!), chains, github: fakeGitHub(), signal },
    ...{ networks: loadNetworks(process.env), appUrl: process.env.APP_URL! },
  });
}

const log = (line: string) =>
  console.log(`${String(Math.round(performance.now() / 1000)).padStart(3)}s  ${line}`);

async function until<T>(what: string, read: () => Promise<T | undefined | false>): Promise<T> {
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    const value = await read();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Timed out waiting: ${what}`);
}

async function testStop(stop: string, wallet: Keypair) {
  const setup = openTestnet(network);
  const [operator, tipper] = [Keypair.random(), Keypair.random()];
  await Promise.all([operator, tipper].map((key) => setup.fund(key.publicKey())));
  const contractId = await setup.deploy(operator, operator.publicKey());
  const xlm = network.currencies[0]!;
  await setup.list(contractId, operator, xlm);
  await Promise.all([
    setup.linkWallet(contractId, operator, people.tunde.id, wallet),
    setup.openTab(contractId, tipper, people.mina.id, xlm.token, {
      ...{ budget: BUDGET, perTip: 20n * UNIT, perDay: 60n * UNIT, days: 7 },
    }),
  ]);
  const chain = openChain(network, contractId, operator);

  const db = await createTestDb();
  const env = {
    ...process.env,
    DEMO: '',
    APP_URL: 'http://localhost:3000',
    DATABASE_URL: `${process.env.TEST_POSTGRES}/${db.$client.options.database}`,
    TESTNET_CONTRACT_ID: contractId,
    TESTNET_OPERATOR_SECRET: operator.secret(),
  };
  const children: ChildProcess[] = [];
  const start = (...args: string[]) => {
    const child = spawn(process.execPath, args, { env, stdio: ['ignore', 'ignore', 'inherit'] });
    children.push(child);
    return child;
  };

  try {
    // The indexer would find the Tab by itself. This only saves the wait.
    const tab = (await chain.getTab(tipper.publicKey(), xlm.token))!;
    await db
      .insert(tabs)
      .values({ network: 'testnet', ownerAddress: tipper.publicKey(), currency: 'XLM', ...tab });
    const { installationId, owner } = sampleRepo;
    await db
      .insert(installations)
      .values({ githubInstallationId: installationId, accountLogin: owner });
    const [repo] = await db
      .insert(repos)
      .values({ ...sampleRepo, isPrivate: false })
      .returning();
    await receiveComment(db, loadNetworks({}), repo!, {
      ...{ id: 1, body: '/tip @tunde 5 XLM', author: people.mina },
      threadNumber: samplePullRequest,
      writtenAt: new Date(),
    });
    const [command] = await db.select().from(commands);
    await verifyCommand(db, fakeGitHub(), command!.id);
    await db.delete(jobs).where(eq(jobs.kind, 'verify_command'));

    const doomed = start(import.meta.filename, stop);
    if (STOPS[stop] === null) {
      await until('a recorded result', () =>
        db.$count(submissions, eq(submissions.status, 'succeeded')),
      );
      doomed.kill('SIGKILL');
    }
    const [, signal] = doomed.exitCode === null ? await once(doomed, 'exit') : [];
    if (signal !== 'SIGKILL') throw new Error(`The worker ended with ${signal}, not SIGKILL`);
    const [left] = await db.select().from(submissions);
    const found = left ? `${left.status} submission` : 'no submission';
    log(`${stop.padEnd(30)} killed, leaving ${found}. Restarting`);

    const restarted = start(join(import.meta.dirname, '../main.ts'));
    const tip = await until('the tip to be paid', async () => {
      const [row] = await db.select().from(tips);
      return row && ['paid', 'held', 'failed'].includes(row.state) && row;
    });
    // Long enough for the restarted worker to pay again, if it were going to.
    await until('the job to finish', async () => {
      return (await db.$count(jobs, eq(jobs.kind, 'submit_tip'))) === 0;
    });
    await new Promise((resolve) => setTimeout(resolve, 8000));
    restarted.kill('SIGTERM');
    await once(restarted, 'exit');

    const events = [];
    for (let cursor: string | null = null, more = true; more;) {
      const page: Awaited<ReturnType<Chain['getEvents']>> = await chain.getEvents(cursor, 100);
      events.push(...page.events);
      ({ cursor, more } = page);
    }
    const payments = events.filter(
      ({ type, topics }) => type === 'tip_sent' && topics[0] === tip.chainTipId,
    );
    const spent = BUDGET - (await chain.getTab(tipper.publicKey(), xlm.token))!.remaining;
    log(`${stop.padEnd(30)} ${tip.state}, on-chain payments: ${payments.length}`);
    return { stop, state: tip.state, payments: payments.length, spent, hash: payments[0]?.txHash };
  } finally {
    for (const child of children) if (child.exitCode === null) child.kill('SIGKILL');
    await db.$client.end();
  }
}

async function main() {
  const stopPostgres = await startPostgres();
  try {
    const wallet = Keypair.random();
    const setup = openTestnet(network);
    await setup.fund(wallet.publicKey());
    const balance = async () => (await setup.server.getAccountEntry(wallet.publicKey())).balance;
    const before = await balance();
    log('Creating a contract, accounts and a database for each step');
    const results = await Promise.all(Object.keys(STOPS).map((stop) => testStop(stop, wallet)));
    const received = (await balance()) - before;

    console.log('\nStopped after step              Tip    Payments  Left the Tab  Transaction');
    for (const { stop, state, payments, spent, hash } of results) {
      const amount = `${spent / UNIT} XLM`;
      console.log(
        `${stop.padEnd(32)}${state.padEnd(7)}${`${payments}`.padEnd(10)}${amount.padEnd(14)}${hash}`,
      );
    }
    const expected = TIP * BigInt(results.length);
    console.log(
      `\nThe receiver's wallet gained ${received / UNIT} XLM; ${expected / UNIT} expected.`,
    );
    const isExact = results.every(
      ({ payments, spent, state }) => payments === 1 && spent === TIP && state === 'paid',
    );
    if (!isExact || received !== expected) throw new Error('A tip was not paid exactly once');
    console.log('Every tip was paid exactly once.');
  } finally {
    stopPostgres();
  }
}

const stop = process.argv[2];
await (stop ? doomedWorker(stop) : main());
