/** What the review of 29 December 2026 found, by its number there. */
import { openChain, type Chain, type ChainTip } from '@commend/core/chain';
import type { Db } from '@commend/core/db';
import { loadNetworks } from '@commend/core/networks';
import { commands, installations, repos, submissions, tips, users } from '@commend/core/schema';
import { checkWalletTransaction } from '@commend/core/wallet-transactions';
import { createWalletTip } from '@commend/core/web-tips';
import { fakeGitHub, people, samplePullRequest, sampleRepo } from '@commend/fixtures/github';
import { Account, Asset, Keypair, Operation, TransactionBuilder } from '@stellar/stellar-sdk';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { createTestDb } from '../../../packages/core/test/postgres.ts';

const { testnet } = loadNetworks({});
const XLM = testnet.currencies[0]!.token;
const wallet = Keypair.random();
const thread = { owner: sampleRepo.owner, name: sampleRepo.name, number: samplePullRequest };
let db: Db;
let repoId: string;
let mina: typeof users.$inferSelect;
let running: ReturnType<(typeof import('../src/lib/server/app.ts'))['app']>;

beforeAll(async () => {
  db = await createTestDb();
  Object.assign(process.env, {
    ...{ APP_URL: 'http://localhost:3000', SESSION_SECRET: 'a test secret', DEMO: '' },
    ...{ GITHUB_APP_ID: '1', GITHUB_PRIVATE_KEY: 'unused' },
    TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
    DATABASE_URL: `${process.env.TEST_POSTGRES}/${db.$client.options.database}`,
  });
  running = (await import('../src/lib/server/app.ts')).app();
  running.github = fakeGitHub();
  await db
    .insert(installations)
    .values({ githubInstallationId: sampleRepo.installationId, accountLogin: sampleRepo.owner });
  const [repo] = await db
    .insert(repos)
    .values({ ...sampleRepo, isPrivate: false })
    .returning();
  repoId = repo!.id;
  const { id: githubId, login } = people.mina;
  [mina] = (await db.insert(users).values({ githubId, login }).returning()) as [typeof mina];
});
afterAll(async () => {
  await Promise.all([db.$client.end(), running.db.$client.end()]);
});

test('3. an answer lost after sending is not called "nothing was sent"', async () => {
  const sent: string[] = [];
  let isDown = false;
  let landed = false;
  const onChain = new Map<string, ChainTip>();
  const chain = {
    ...openChain(testnet, XLM, Keypair.random()),
    pause: async () => {},
    prepareForWallet: async (source: string) => {
      const transaction = new TransactionBuilder(new Account(source, '1'), {
        ...{ fee: '100', networkPassphrase: testnet.passphrase },
      })
        .addOperation(
          Operation.payment({ asset: Asset.native(), amount: '1', destination: source }),
        )
        .setTimeout(300)
        .build();
      const txHash = Buffer.from(transaction.hash()).toString('hex');
      const validUntil = new Date(Date.now() + 300_000);
      return { txHash, envelope: transaction.toXdr(), validUntil };
    },
    send: async (envelope: string) => {
      sent.push(envelope);
      isDown = true;
      return { status: 'PENDING', reason: null };
    },
    getTransaction: async () => {
      if (landed) return { status: 'SUCCESS', ledger: 7 };
      if (isDown) throw new Error('Stellar RPC: fetch failed');
      return { status: 'NOT_FOUND', closedAt: new Date() };
    },
    getTips: async () => onChain,
  } as unknown as Chain;
  running.chains = [chain];
  const { tipId, submission } = await createWalletTip({ db, chain }, fakeGitHub(), null, {
    ...{ thread, receiver: 'kofi', currency: 'XLM', amount: 10n ** 7n, note: null, hidden: true },
    wallet: wallet.publicKey(),
  });
  const transaction = TransactionBuilder.fromXdr(submission.envelope, testnet.passphrase);
  transaction.sign(wallet);
  const { POST } = await import('../src/routes/api/[network=network]/transactions/+server.ts');
  const request = new Request('http://localhost', {
    ...{ method: 'POST', body: JSON.stringify({ envelope: transaction.toXdr() }) },
  });
  const event = { request, params: { network: 'testnet' }, locals: { user: null } };
  const response = await POST(event as unknown as Parameters<typeof POST>[0]);
  const { message = '', status } = (await response.json()) as { message?: string; status?: string };

  // It was sent, and the worker sees it land. Whoever "tried again" has paid twice.
  expect(sent).toHaveLength(1);
  const [tip] = await db.select().from(tips).where(eq(tips.id, tipId));
  onChain.set(tip!.chainTipId!, {
    ...{ receiver: people.kofi.id, amount: 10n ** 7n, token: XLM, refundTo: null },
    ...{ expiresAt: new Date(), status: 'Paid' },
  });
  landed = true;
  const [row] = await db.select().from(submissions).where(eq(submissions.id, submission.id));
  await checkWalletTransaction({ db, chain }, row!);
  const [after] = await db.select().from(tips).where(eq(tips.id, tipId));
  expect(after!.state).toBe('paid');
  expect(message).not.toContain('Nothing was sent');
  expect(status).toBe('pending');
});

test('7. a panel opened on testnet does not post a tip of real money', async () => {
  const chainOn = (name: 'testnet' | 'mainnet') =>
    ({
      network: { ...testnet, name },
      getWallet: async () => null,
      getHoldings: async () => null,
    }) as unknown as Chain;
  running.chains = [chainOn('testnet'), chainOn('mainnet')];
  const { encryptedToken } = await signIn();
  await db.update(users).set({ githubTokenEncrypted: encryptedToken }).where(eq(users.id, mina.id));
  const posted: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/comments')) posted.push(url);
    return new Response(JSON.stringify({ html_url: url }), { status: 200 });
  });
  const { postTip, viewThread } = await import('../src/lib/server/extension.ts');
  const name = `${sampleRepo.owner}/${sampleRepo.name}`;
  const view = await viewThread(mina, name, samplePullRequest, 'tunde');
  expect(view.network).toBe('testnet');
  // An administrator switches the repository while the panel is open.
  await db.update(repos).set({ network: 'mainnet' }).where(eq(repos.id, repoId));
  await postTip(mina, {
    network: view.network,
    ...{ requestId: crypto.randomUUID(), repo: name, number: samplePullRequest },
    ...{ receiver: 'tunde', amount: '5', currency: 'XLM', note: '' },
  }).catch(() => null);
  await db.update(repos).set({ network: 'testnet' }).where(eq(repos.id, repoId));
  vi.unstubAllGlobals();
  expect(posted).toEqual([]);
});

/** A stored token, encrypted by the real code. */
async function signIn() {
  const { finishLogin } = await import('../src/lib/server/github-login.ts');
  Object.assign(running.config, {
    github: { ...running.config.github, clientId: 'client', clientSecret: 'secret' },
  });
  const { id, login } = people.mina;
  vi.stubGlobal('fetch', async (url: string) => {
    const body = url.includes('/login/oauth/')
      ? { access_token: 'token' }
      : { id, login, avatar_url: 'a', created_at: '2020-01-01' };
    return new Response(JSON.stringify(body));
  });
  const user = await finishLogin('code');
  return { encryptedToken: user.githubTokenEncrypted };
}

test('10. a deleted account stays deleted on old tips, notes included', async () => {
  const { deleteAccount } = await import('../src/lib/server/account.ts');
  const { listTips } = await import('../src/lib/server/views.ts');
  const { id: githubId, login } = people.ada;
  const addAda = async () => (await db.insert(users).values({ githubId, login }).returning())[0]!;
  const ada = await addAda();
  const save = async (note: string, tipperUserId: string, receiverGithubId: number) => {
    const [command] = await db
      .insert(commands)
      .values({
        ...{ network: 'testnet', source: 'web', repoId, threadNumber: 42, note },
        ...{ target: '@x', currency: 'XLM', total: 10n ** 7n },
      })
      .returning();
    const [tip] = await db
      .insert(tips)
      .values({
        ...{ network: 'testnet', commandId: command!.id, tipperUserId, receiverGithubId },
        ...{ amount: 10n ** 7n, state: 'paid' },
      })
      .returning();
    return tip!.id;
  };
  const given = await save('written by Ada', ada.id, people.kofi.id);
  const received = await save('for Ada', mina.id, githubId);
  await deleteAccount(ada);
  // Someone tips @ada again. `verifyCommand` and `saveTip` store the receiver's login like this.
  await addAda();
  const read = async (id: string) => (await listTips(db, eq(tips.id, id)))[0]!.view;
  expect.soft((await read(given)).note).toBeNull();
  expect.soft((await read(received)).to).toBe('Deleted user');
});
