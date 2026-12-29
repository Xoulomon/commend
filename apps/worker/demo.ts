import { randomBytes } from 'node:crypto';
import { openChain, type Chain } from '@commend/core/chain';
import { receiveComment } from '@commend/core/commands';
import { loadConfig } from '@commend/core/config';
import type { Db } from '@commend/core/db';
import { readDemo, writeDemo, type Demo } from '@commend/core/demo';
import { UNIT } from '@commend/core/money';
import { explorerUrl, type Env, type Networks } from '@commend/core/networks';
import { commands, installations, repos, submissions, tips } from '@commend/core/schema';
import { people, samplePullRequest, sampleRepo } from '@commend/fixtures/github';
import { Asset, Keypair, Operation } from '@stellar/stellar-sdk';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { openTestnet } from './testnet.ts';
import { pause } from './worker.ts';

const RETRY_MS = 10_000;
const TABS = {
  XLM: { budget: 200n * UNIT, perTip: 20n * UNIT, perDay: 60n * UNIT, days: 30 },
  TUSD: { budget: 100n * UNIT, perTip: 10n * UNIT, perDay: 30n * UNIT, days: 30 },
};

/** Sample comments, with IDs that GitHub will never reach. One is paid, one is held because Kofi
 * has no wallet, one is in the test dollar and one is split. */
const FIRST_COMMENT = 9_000_000_000_101;
const COMMENTS = [
  '/tip @tunde 5 XLM for the careful fix',
  '/tip @kofi 3 XLM for the review',
  '/tip @ada 4 TUSD for catching the race',
  '/tip team 12 XLM',
];

const newDemo = (): Demo => {
  const secret = () => Keypair.random().secret();
  const issuer = Keypair.random();
  return {
    env: {
      TESTNET_OPERATOR_SECRET: secret(),
      TESTNET_DEPOSIT_SECRET: secret(),
      DEMO_TUSD_ISSUER: issuer.publicKey(),
      SESSION_SECRET: randomBytes(32).toString('hex'),
      GITHUB_WEBHOOK_SECRET: randomBytes(32).toString('hex'),
      TOKEN_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
    },
    accounts: {
      ...{ admin: secret(), issuer: issuer.secret() },
      ...{ mina: secret(), tunde: secret(), ada: secret(), sam: secret() },
      // Never funded, so that signing in as Kofi shows how a new wallet is set up.
      kofi: secret(),
    },
    setup: { step: 'Creating accounts', error: null, ready: false },
  };
};

/** Creates accounts and a new contract on testnet, or finds the ones made earlier. Every step can
 * be repeated, and is until it works. Throws if the worker is stopped first. */
export async function setUpDemo(env: Env, signal: AbortSignal): Promise<Networks> {
  // Saved before anything is funded, so a crash can't lose the keys.
  const demo = readDemo(env) ?? newDemo();
  writeDemo(env, demo);

  async function step(name: string, work: () => Promise<unknown>): Promise<void> {
    while (!signal.aborted) {
      demo.setup = {
        ...demo.setup,
        step: name,
        error: demo.setup.step === name ? demo.setup.error : null,
      };
      writeDemo(env, demo);
      console.log(`Demo setup: ${name}`);
      try {
        await work();
        demo.setup.error = null;
        return;
      } catch (error) {
        demo.setup.error = error instanceof Error ? error.message : String(error);
        writeDemo(env, demo);
        console.error(`Demo setup stopped at "${name}": ${demo.setup.error}. Trying again`);
        await pause(RETRY_MS, signal);
      }
    }
    // The later steps need this one, so stopping must not fall through to them.
    signal.throwIfAborted();
  }

  const networks = () => loadConfig(env).networks;
  const testnet = openTestnet(networks().testnet);
  const operator = Keypair.fromSecret(demo.env.TESTNET_OPERATOR_SECRET!);
  const deposit = Keypair.fromSecret(demo.env.TESTNET_DEPOSIT_SECRET!);
  const keys = Object.fromEntries(
    Object.entries(demo.accounts).map(([name, secret]) => [name, Keypair.fromSecret(secret)]),
  );
  const [admin, issuer, mina] = [keys.admin!, keys.issuer!, keys.mina!];

  /** An account can receive a currency only once it has a trustline for it. */
  const addTrustlines = async () => {
    const chain = openChain(networks().testnet, demo.env.TESTNET_CONTRACT_ID!, operator);
    const holdings = await chain.getHoldings(deposit.publicKey());
    const missing = networks().testnet.currencies.filter(({ code }) => !holdings?.get(code));
    if (missing.length === 0) return;
    await testnet.run(
      deposit,
      missing.map(({ code, issuer }) => Operation.changeTrust({ asset: new Asset(code, issuer!) })),
    );
  };

  if (demo.setup.ready) {
    await step('Looking for the contract made earlier', async () => {
      if (await testnet.exists(demo.env.TESTNET_CONTRACT_ID!)) return;
      throw new Error('Testnet has been reset. Run "docker compose down -v" and start again');
    });
    await step('Checking the deposit account', addTrustlines);
  } else {
    await step('Funding accounts from the testnet faucet', () =>
      Promise.all(
        [operator, deposit, ...Object.values(keys)]
          .filter((key) => key !== keys.kofi)
          .map((key) => testnet.fund(key.publicKey())),
      ),
    );
    await step('Deploying the contract', async () => {
      demo.env.TESTNET_CONTRACT_ID ??= await testnet.deploy(admin, operator.publicKey());
      writeDemo(env, demo);
    });
    const contractId = demo.env.TESTNET_CONTRACT_ID!;
    const { currencies } = networks().testnet;
    const currency = (code: string) => currencies.find((listed) => listed.code === code)!;

    await step('Listing currencies and issuing TUSD', () =>
      Promise.all([
        addTrustlines(),
        (async () => {
          for (const code of ['XLM', 'TUSD']) await testnet.list(contractId, admin, currency(code));
        })(),
        (async () => {
          const tusd = new Asset('TUSD', issuer.publicKey());
          const holders = [mina, keys.tunde!, keys.ada!];
          if (!(await testnet.exists(currency('TUSD').token))) {
            await testnet.run(issuer, [Operation.createStellarAssetContract({ asset: tusd })]);
          }
          await testnet.run(
            issuer,
            [
              ...holders.map((holder) =>
                Operation.changeTrust({ asset: tusd, source: holder.publicKey() }),
              ),
              Operation.payment({ asset: tusd, amount: '1000', destination: mina.publicKey() }),
            ],
            holders,
          );
        })(),
      ]),
    );

    const chain = openChain(networks().testnet, contractId, operator);
    await step("Linking wallets and opening Mina's Tabs", () =>
      Promise.all([
        (async () => {
          for (const code of ['USDC', 'EURC'])
            await testnet.list(contractId, admin, currency(code));
        })(),
        (async () => {
          for (const name of ['tunde', 'ada'] as const) {
            const { id } = people[name];
            if (await chain.getWallet(id)) continue;
            await testnet.linkWallet(contractId, operator, id, keys[name]!);
          }
        })(),
        (async () => {
          for (const code of ['XLM', 'TUSD'] as const) {
            const { token } = currency(code);
            if (await chain.getTab(mina.publicKey(), token)) continue;
            await testnet.openTab(contractId, mina, people.mina.id, token, TABS[code]);
          }
        })(),
      ]),
    );
  }
  demo.setup = { step: 'Finished', error: null, ready: true };
  writeDemo(env, demo);
  return networks();
}

/** Sends the sample comments through the same path as real ones, then prints what happened. */
export async function sendSampleTips(
  db: Db,
  chain: Chain,
  networks: Networks,
  env: Env,
  signal: AbortSignal,
) {
  const started = performance.now();
  const { installationId, owner } = sampleRepo;
  await db
    .insert(installations)
    .values({ githubInstallationId: installationId, accountLogin: owner })
    .onConflictDoNothing();
  await db
    .insert(repos)
    .values({ ...sampleRepo, isPrivate: false })
    .onConflictDoNothing();
  const [repo] = await db
    .select()
    .from(repos)
    .where(eq(repos.githubRepoId, sampleRepo.githubRepoId));
  const ids = COMMENTS.map((_, index) => FIRST_COMMENT + index);
  for (const [index, body] of COMMENTS.entries()) {
    const comment = { id: ids[index]!, body, threadNumber: samplePullRequest };
    await receiveComment(db, networks, repo!, {
      ...comment,
      writtenAt: new Date(),
      author: people.mina,
    });
  }

  const read = () =>
    db
      .select()
      .from(commands)
      .leftJoin(tips, eq(tips.commandId, commands.id))
      .leftJoin(submissions, eq(submissions.id, tips.submissionId))
      .where(and(eq(commands.source, 'comment'), inArray(commands.commentId, ids)))
      .orderBy(asc(commands.commentId), asc(tips.receiverGithubId));
  type Rows = Awaited<ReturnType<typeof read>>;
  const isDone = ({ commands: command, tips: tip }: Rows[number]) =>
    command.errorCode ?? (tip && ['held', 'paid', 'refunded', 'failed'].includes(tip.state));
  let rows = await read();
  while (!rows.every(isDone) && !signal.aborted) {
    await pause(1000, signal);
    rows = await read();
  }
  if (signal.aborted) return;

  const lines = COMMENTS.flatMap((body, index) => {
    const own = rows.filter((row) => row.commands.commentId === ids[index]);
    const states = own.map(({ tips: tip }) => tip?.errorCode ?? tip?.state ?? 'not sent');
    const hash = own[0]?.submissions?.txHash;
    return [
      `  ${body}: ${states.join(', ')}`,
      `    ${hash ? explorerUrl('testnet', 'tx', hash) : 'no transaction'}`,
    ];
  });
  const seconds = Math.round((performance.now() - started) / 1000);
  console.log(
    [
      '',
      `Demo ready: ${env.APP_URL}`,
      `Contract ${chain.contractId}`,
      `  ${explorerUrl('testnet', 'contract', chain.contractId)}`,
      `Sample tips, sent through the worker in ${seconds} seconds. GitHub is simulated; the payments are real testnet ones.`,
      ...lines,
      '',
    ].join('\n'),
  );
}
