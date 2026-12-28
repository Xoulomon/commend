import { randomUUID } from 'node:crypto';
import type { Db } from '@commend/core/db';
import { loadNetworks } from '@commend/core/networks';
import { commands, installations, repos, tips, users } from '@commend/core/schema';
import { Keypair } from '@stellar/stellar-sdk';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { createTestDb } from '../../../packages/core/test/postgres.ts';
import { queryOf, readChoice } from '../src/lib/board.ts';
import { drawBadge } from '../src/lib/server/badge.ts';

/** What GitHub would say about the repositories someone runs. */
let runs: number[] = [];
vi.mock('../src/lib/server/github-login.ts', () => ({ adminRepoIds: async () => runs }));

const [SHOWN, SECRET] = [101, 102];
let db: Db;
let get: (path: string, user?: object | null) => Promise<{ status: number; text: string }>;
let watch: () => Promise<{ next: () => Promise<string>; stop: () => void }>;

async function tip(repo: number, from: string | null, to: number) {
  const [place] = (await db.select().from(repos)).filter(
    ({ githubRepoId }) => githubRepoId === repo,
  );
  const [tipper] = (await db.select().from(users)).filter(({ login }) => login === from);
  const [command] = await db
    .insert(commands)
    .values({
      ...{ network: 'testnet', source: 'web', repoId: place!.id, threadNumber: 7 },
      ...{ currency: 'XLM', total: 10n ** 7n },
    })
    .returning();
  await db.insert(tips).values({
    ...{ network: 'testnet', commandId: command!.id, chainTipId: randomUUID(), state: 'paid' },
    ...{ tipperUserId: tipper?.id ?? null, hidden: !tipper, receiverGithubId: to },
    ...{ amount: 10n ** 7n, usdCents: 100n },
  });
}

beforeAll(async () => {
  db = await createTestDb();
  const contract = loadNetworks({}).testnet.currencies[0]!.token;
  Object.assign(process.env, {
    ...{ APP_URL: 'http://localhost:3000', DEMO: '', TESTNET_CONTRACT_ID: contract },
    ...{ TESTNET_OPERATOR_SECRET: Keypair.random().secret() },
    ...{ TESTNET_DEPOSIT_SECRET: Keypair.random().secret() },
    DATABASE_URL: `${process.env.TEST_POSTGRES}/${db.$client.options.database}`,
  });
  await db.insert(installations).values({ githubInstallationId: 1, accountLogin: 'org' });
  await db
    .insert(users)
    .values(
      ['open-tipper', 'hidden-tipper', 'secret-tipper', 'receiver', 'secret-receiver'].map(
        (login, index) => ({ githubId: index + 1, login }),
      ),
    );
  await db.insert(repos).values(
    [
      { githubRepoId: SHOWN, name: 'shown', isPrivate: false },
      { githubRepoId: SECRET, name: 'secret', isPrivate: true },
      { githubRepoId: 103, name: 'quiet', isPrivate: false },
    ].map((each) => ({ ...each, owner: 'org', installationId: 1 })),
  );
  await tip(SHOWN, 'open-tipper', 4);
  await tip(SHOWN, null, 4);
  await tip(SECRET, 'secret-tipper', 5);

  const board = await import('../src/routes/api/[network=network]/leaderboard/[board]/+server.ts');
  const badge = await import('../src/routes/badge/[network=network]/[owner]/[repo].svg/+server.ts');
  const live = await import('../src/routes/api/[network=network]/live/+server.ts');
  const repo = await import('../src/routes/[network=network]/r/[owner]/[repo]/+page.server.ts');
  const person = await import('../src/routes/[network=network]/u/[login]/+page.server.ts');
  const network = 'testnet';
  get = async (path, user = null) => {
    const url = new URL(path, 'http://localhost:3000');
    const [kind, one = '', two = ''] = url.pathname.slice(1).split('/');
    const event = (params: object) =>
      ({
        ...{ url, params: { network, ...params }, locals: { user } },
        ...{ setHeaders: () => {}, depends: () => {} },
      }) as never;
    try {
      let answer: unknown;
      if (kind === 'board') answer = await board.GET(event({ board: one }));
      if (kind === 'badge') answer = await badge.GET(event({ owner: one, repo: two }));
      if (kind === 'r') answer = await repo.load(event({ owner: one, repo: two }));
      if (kind === 'u') answer = await person.load(event({ login: one }));
      if (answer instanceof Response) return { status: answer.status, text: await answer.text() };
      return { status: 200, text: JSON.stringify(answer) };
    } catch (error) {
      const { status, body } = error as { status: number; body: unknown };
      return { status, text: JSON.stringify(body) };
    }
  };
  watch = async () => {
    const leaving = new AbortController();
    const request = new Request('http://localhost:3000', { signal: leaving.signal });
    const { body } = await live.GET({ request, params: { network } } as never);
    const reader = body!.getReader();
    return {
      next: async () => new TextDecoder().decode((await reader.read()).value),
      stop: () => leaving.abort(),
    };
  };
});
afterAll(async () => {
  const { app } = await import('../src/lib/server/app.ts');
  await Promise.all([db.$client.end(), app().db.$client.end()]);
});

test('no answer names a hidden tipper, a private repository or anyone tipped there', async () => {
  const paths = [
    ...['repositories', 'received', 'given'].map((board) => `/board/${board}?period=all&top=100`),
    ...['/r/org/shown', '/u/receiver', '/u/open-tipper', '/badge/org/shown'],
  ];
  for (const path of paths) {
    const { status, text } = await get(path);
    expect(status, path).toBe(200);
    expect(text, path).not.toMatch(/secret|hidden-tipper/);
  }
  expect(JSON.parse((await get('/board/repositories')).text).rows).toMatchObject([
    { name: 'org/shown', tippers: 1, value: '2.00', tips: 2 },
  ]);
});

test('what is private looks the same as what does not exist', async () => {
  for (const [hidden, missing] of [
    ['/r/org/secret', '/r/org/nothing'],
    ['/badge/org/secret', '/badge/org/nothing'],
    ['/u/hidden-tipper', '/u/nobody'],
    ['/u/secret-receiver', '/u/nobody'],
  ] as const) {
    const [one, other] = [await get(hidden), await get(missing)];
    expect(one.status, hidden).toBe(404);
    expect(one.text.replace(hidden.split('/').at(-1)!, '')).toBe(
      other.text.replace(missing.split('/').at(-1)!, ''),
    );
  }
});

test('my repos needs sign-in, and lists only public ones this person can administer', async () => {
  expect((await get('/board/mine')).status).toBe(401);
  const user = { id: randomUUID(), githubId: 1, login: 'open-tipper' };
  runs = [SECRET, 103];
  const { text } = await get('/board/mine', user);
  expect(JSON.parse(text).rows).toMatchObject([{ name: 'org/quiet', tips: 0, value: null }]);
  runs = [];
  expect(JSON.parse((await get('/board/mine', user)).text).rows).toEqual([]);
});

test('an unknown board is refused, and unknown filters fall back', async () => {
  expect((await get('/board/toString')).status).toBe(404);
  const read = (query: string) => readChoice(new URLSearchParams(query), ['XLM', 'USDC']);
  const choice = read('board=received&period=7d&currency=usdc&owner=mina&top=20');
  expect(queryOf(choice)).toBe('?board=received&period=7d&currency=USDC&owner=mina&top=20');
  expect(queryOf(read('board=constructor&period=1y&sort=x&currency=DOGE&top=-5'))).toBe('?');
  expect(read('top=99999').top).toBe(100);
});

test('the badge counts, and whatever the repository is called stays text', async () => {
  const { text } = await get('/badge/ORG/Shown');
  expect(text).toContain('org/shown on Commend testnet: 2 tips from 1 tipper');
  const name = `"/><script>alert('x')</script>&`;
  const drawn = drawBadge(name, 'mainnet', 0, 0);
  expect(drawn).not.toMatch(/<script|'x'/);
  expect(drawn).toContain('&#60;script&#62;');
  expect(drawn).toContain('no tips yet');
});

test('watchers hear of a new tip, but not of one in a private repository', async () => {
  const [one, two] = [await watch(), await watch()];
  const first = await one.next();
  expect(first).toMatch(/^data: 2:/);
  expect(await two.next()).toBe(first);
  await tip(SECRET, 'secret-tipper', 5);
  const next = Promise.all([one.next(), two.next()]);
  await new Promise((resolve) => setTimeout(resolve, 2000));
  await tip(SHOWN, 'open-tipper', 4);
  // The first news is of the second tip.
  for (const news of await next) expect(news).toMatch(/^data: 3:/);
  one.stop();
  two.stop();
});
