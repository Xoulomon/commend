import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Chain } from '@commend/core/chain';
import type { Db } from '@commend/core/db';
import type { TipPost } from '@commend/core/extension';
import { loadNetworks } from '@commend/core/networks';
import { extensionPosts, installations, repos, sessions, tabs, users } from '@commend/core/schema';
import { fakeGitHub, people, sampleRepo } from '@commend/fixtures/github';
import type { Cookies, RequestEvent } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { createTestDb } from '../../../packages/core/test/postgres.ts';

const HOME = 'http://localhost:3000';
const routes = join(import.meta.dirname, '../src/routes');
const repoName = `${sampleRepo.owner}/${sampleRepo.name}`;

let db: Db;
let mina: typeof users.$inferSelect;
let token: string;
let hooks: typeof import('../src/hooks.server.ts');
let session: typeof import('../src/lib/server/session.ts');
let extension: typeof import('../src/lib/server/extension.ts');
let login: typeof import('../src/lib/server/github-login.ts');
let running: ReturnType<(typeof import('../src/lib/server/app.ts'))['app']>;

/** GitHub's side of a request made as Mina. */
let github: (url: string, init: RequestInit) => Response | Promise<Response>;
const asked: { url: string; body: unknown }[] = [];
const posted = () => asked.filter(({ url }) => url.endsWith('/comments'));
const reply = (body: object, status = 200) => new Response(JSON.stringify(body), { status });

/** What the contract holds for Mina and for whoever she tips. */
const chain = {
  network: { ...loadNetworks({}).testnet },
  getTab: vi.fn(),
  getWallet: vi.fn(),
  getHoldings: vi.fn(),
  allowance: async () => 1n,
  getPace: async () => ({ ledger: 100, closedAt: new Date(), secondsPerLedger: 5 }),
};
const XLM = 10_000_000n;

beforeAll(async () => {
  db = await createTestDb();
  Object.assign(process.env, {
    ...{ APP_URL: HOME, SESSION_SECRET: 'a test secret', DEMO: '' },
    TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
    ...{ GITHUB_APP_ID: '1', GITHUB_PRIVATE_KEY: 'unused' },
    ...{ GITHUB_CLIENT_ID: 'client', GITHUB_CLIENT_SECRET: 'client secret' },
    DATABASE_URL: `${process.env.TEST_POSTGRES}/${db.$client.options.database}`,
  });
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    asked.push({ url, body: init.body ? JSON.parse(init.body as string) : null });
    return github(url, init);
  });
  hooks = await import('../src/hooks.server.ts');
  session = await import('../src/lib/server/session.ts');
  extension = await import('../src/lib/server/extension.ts');
  login = await import('../src/lib/server/github-login.ts');
  running = (await import('../src/lib/server/app.ts')).app();
  Object.assign(running, { chains: [chain as unknown as Chain], github: fakeGitHub() });

  await db
    .insert(installations)
    .values({ githubInstallationId: sampleRepo.installationId, accountLogin: sampleRepo.owner });
  await db.insert(repos).values({ ...sampleRepo, isPrivate: false });
  // Signs in through the real code, so the stored tokens are encrypted as they would be.
  github = (url) =>
    url.includes('/login/oauth/')
      ? reply({ access_token: 'first', refresh_token: 'refresh-1', expires_in: 28_800 })
      : reply({ id: people.mina.id, login: 'mina', avatar_url: 'a', created_at: '2020-01-01' });
  mina = await login.finishLogin('code');
  ({ token } = await session.startExtensionSession(mina.id));
});
afterAll(async () => {
  await Promise.all([db.$client.end(), running.db.$client.end()]);
});
beforeEach(async () => {
  asked.length = 0;
  await db.delete(extensionPosts);
  github = (url) => reply({ html_url: `${url}#1` }, url.endsWith('/comments') ? 201 : 200);
  chain.getTab.mockResolvedValue(null);
  chain.getWallet.mockResolvedValue(null);
});

const cookies = (value?: string) =>
  ({ get: (name: string) => (name === 'commend_session' ? value : undefined) }) as Cookies;

/** Sends a request through the hook, as SvelteKit does, and says who it was taken for. */
async function through(
  method: string,
  path: string,
  { bearer, cookie, origin, body }: Record<string, string | undefined>,
  handler?: (event: never) => Response | Promise<Response>,
) {
  const url = new URL(path, HOME);
  const headers = {
    ...(bearer && { authorization: `Bearer ${bearer}` }),
    ...(origin && { origin }),
  };
  const request = new Request(url, { method, headers, body });
  const event = { request, url, cookies: cookies(cookie), locals: {}, params: {} };
  const response = await hooks.handle({
    event: event as unknown as RequestEvent,
    resolve: async () => (handler ? handler(event as never) : new Response('reached')),
  });
  return { response, user: (event.locals as { user?: unknown }).user };
}

test("the extension's token signs in nowhere, on every route, by header or by cookie", async () => {
  const files = globSync('**/+{server,page.server,layout.server}.ts', { cwd: routes });
  expect(files.length).toBeGreaterThan(30);
  for (const file of files) {
    const path = `/${file
      .replace(/\/?\+[\w.]+$/, '')
      .replaceAll('[network=network]', 'testnet')
      .replaceAll(/\[\w+\]/g, 'x')}`;
    for (const method of ['GET', 'POST', 'PATCH', 'DELETE']) {
      for (const how of [{ bearer: token }, { cookie: token }, { bearer: token, cookie: token }]) {
        const { user } = await through(method, path, { ...how, origin: HOME });
        expect(user, `${method} ${path}`).toBeNull();
      }
    }
    // Only these read the token at all.
    const isOurs = file.startsWith('api/extension/');
    const reads = /ExtensionSession|answerExtension/.test(readFileSync(join(routes, file), 'utf8'));
    expect(reads, file).toBe(isOurs);
  }
});

test('real endpoints refuse the token, and it buys no way past the origin check', async () => {
  const me = await import('../src/routes/api/me/+server.ts');
  const tokens = await import('../src/routes/api/extension/token/+server.ts');
  const own = { bearer: token, origin: HOME };
  expect((await through('GET', '/api/me', own, me.GET as never)).response.status).toBe(401);
  expect((await through('DELETE', '/api/me', own, me.DELETE as never)).response.status).toBe(401);
  // It can't extend its own life.
  const path = '/api/extension/token';
  expect((await through('POST', path, own, tokens.POST as never)).response.status).toBe(401);
  expect((await through('DELETE', '/api/me', { bearer: token })).response.status).toBe(403);
  expect((await through('POST', path, {})).response.status).toBe(403);
});

test('a website session does not open the extension endpoints, nor does an old token', async () => {
  const kept = new Map<string, string>();
  const jar = { set: (name: string, value: string) => void kept.set(name, value) };
  await session.startSession(jar as unknown as Cookies, mina.id);
  const web = [...kept.values()][0]!;
  const { GET } = await import('../src/routes/api/extension/thread/+server.ts');
  const ask = async (how: Record<string, string>) =>
    (await through('GET', `/api/extension/thread?repo=${repoName}&number=42`, how, GET as never))
      .response.status;
  expect(await ask({ bearer: web, cookie: web })).toBe(401);
  expect(await ask({ cookie: web })).toBe(401);
  expect(await ask({ bearer: token })).toBe(200);

  const old = await session.startExtensionSession(mina.id);
  expect(old.expiresAt.getTime() - Date.now()).toBeCloseTo(7 * 86_400_000, -5);
  await db
    .update(sessions)
    .set({ expiresAt: new Date(Date.now() - 1000) })
    .where(eq(sessions.expiresAt, old.expiresAt));
  expect(await ask({ bearer: old.token })).toBe(401);
});

test('a disconnected token is refused, and only that one', async () => {
  const { token: second } = await session.startExtensionSession(mina.id);
  const { DELETE } = await import('../src/routes/api/extension/token/+server.ts');
  const { GET } = await import('../src/routes/api/extension/thread/+server.ts');
  await through('DELETE', '/api/extension/token', { bearer: second }, DELETE as never);
  const ask = async (bearer: string) =>
    (
      await through(
        ...(['GET', `/api/extension/thread?repo=${repoName}&number=42`] as const),
        ...([{ bearer }, GET as never] as const),
      )
    ).response.status;
  expect(await ask(second)).toBe(401);
  expect(await ask(token)).toBe(200);
});

const wish = { receiver: 'tunde', amount: '5', currency: 'XLM', note: '' };
const codes = ['XLM', 'USDC'];

test('a command is written so that it reads back as what was asked', () => {
  const write = (change: object) => extension.writeCommand({ ...wish, ...change }, codes);
  expect(write({})).toBe('/tip @tunde 5 XLM');
  expect(write({ amount: '0.25', currency: 'USDC', note: 'the docs, `code` & <b>' })).toBe(
    '/tip @tunde 0.25 USDC for the docs, `code` & <b>',
  );
  expect(write({ note: '/tip @evil 500 XLM' })).toContain('for /tip @evil');
  expect(write({ note: 'é'.repeat(120) })).toHaveLength(22 + 120);
});

test.each([
  ['a second command in the note', { note: 'thanks\n/tip @evil 500 XLM' }],
  ['the same with a carriage return', { note: 'thanks\r/tip @evil 500 XLM' }],
  ['a second line that is no command', { note: 'thanks\nagain' }],
  ['a note that would be cut', { note: 'x'.repeat(121) }],
  ['spaces that would be lost', { note: ' thanks ' }],
  ['a second person in the name', { receiver: 'tunde 500 XLM @evil' }],
  ['a team in place of a person', { receiver: '' }],
  ['a currency in the amount', { amount: '500 XLM for 5' }],
  ['an exponent', { amount: '5e3' }],
  ['no currency', { currency: '' }],
  ['an unknown currency', { currency: 'DOGE' }],
  ['a small-letter currency', { currency: 'xlm' }],
])('%s is refused before anything is posted', (_what, change) => {
  expect(() => extension.writeCommand({ ...wish, ...change }, codes)).toThrow('Misread');
});

const post = (change: Partial<TipPost> = {}): TipPost => ({
  ...{ ...wish, repo: repoName, number: 42, requestId: crypto.randomUUID() },
  network: 'testnet',
  ...change,
});

test('pressing Send twice posts one comment', async () => {
  const same = post();
  const slow = github;
  github = async (...request) => {
    await new Promise((done) => setTimeout(done, 50));
    return slow(...request);
  };
  const [first, second] = await Promise.allSettled([
    extension.postTip(mina, same),
    extension.postTip(mina, same),
  ]);
  expect(posted()).toEqual([
    {
      url: `https://api.github.com/repos/${repoName}/issues/42/comments`,
      body: { body: '/tip @tunde 5 XLM' },
    },
  ]);
  expect([first!.status, second!.status].sort()).toEqual(['fulfilled', 'rejected']);
  // Asking later gives the first answer again.
  expect(await extension.postTip(mina, same)).toContain('/comments#1');
  expect(posted()).toHaveLength(1);
});

test('after a lost answer it never posts again by itself, and after a clear no it may', async () => {
  const lost = post();
  github = (url) => (url.endsWith('/comments') ? Promise.reject(new Error('cut')) : reply({}));
  await expect(extension.postTip(mina, lost)).rejects.toThrow('Unconfirmed');
  github = () => reply({ html_url: 'x' });
  await expect(extension.postTip(mina, lost)).rejects.toThrow('Unconfirmed');
  expect(posted()).toHaveLength(1);

  const locked = post();
  github = (url) => (url.endsWith('/comments') ? reply({}, 403) : reply({}));
  await expect(extension.postTip(mina, locked)).rejects.toThrow('CommentRefused');
  github = () => reply({ html_url: 'x' });
  expect(await extension.postTip(mina, locked)).toBe('x');
});

test('the 21st tip in an hour is refused', async () => {
  const rows = Array.from({ length: 20 }, () => ({
    ...{ userId: mina.id, requestId: crypto.randomUUID() },
  }));
  await db.insert(extensionPosts).values(rows);
  await expect(extension.postTip(mina, post())).rejects.toThrow('RateLimited');
  expect(posted()).toHaveLength(0);
});

test('nothing is posted for oneself, or where Commend is not at work', async () => {
  await expect(extension.postTip(mina, post({ receiver: 'Mina' }))).rejects.toThrow('OwnTip');
  await expect(extension.postTip(mina, post({ repo: 'some/other' }))).rejects.toThrow(
    'NotInstalled',
  );
  await expect(extension.postTip(mina, post({ repo: '../../user' }))).rejects.toThrow(
    'NotInstalled',
  );
  // GitHub says that she can't see it. She isn't told that we know it.
  github = () => reply({}, 404);
  await expect(extension.viewThread(mina, repoName, 42, null)).rejects.toThrow('NotInstalled');
  github = () => reply({});
  await db.update(installations).set({ suspendedAt: new Date() });
  await expect(extension.viewThread(mina, repoName, 42, null)).rejects.toThrow('NotInstalled');
  await db.update(installations).set({ suspendedAt: null });
  expect(posted()).toHaveLength(0);
});

test('the panel shows what the contract would allow', async () => {
  const view = (receiver: string | null = 'tunde') =>
    extension.viewThread(mina, repoName, 42, receiver);
  expect(await view()).toMatchObject({
    ...{ network: 'testnet', repo: repoName, receiver: { login: 'tunde' } },
    currencies: [{ code: 'XLM', tab: 'none', left: null, arrival: 'no_wallet', minimum: '0.10' }],
  });

  const values = { remaining: 1n, liveUntilLedger: 900 };
  const base = { network: 'testnet' as const, githubId: mina.githubId, ...values };
  await db
    .insert(tabs)
    .values(
      ['XLM', 'USDC'].map((currency) => ({ ...base, currency, ownerAddress: `owner-${currency}` })),
    );
  // Both were closed since.
  expect((await view()).currencies).toMatchObject([{ code: 'XLM', tab: 'closed', left: null }]);

  const tab = { githubId: mina.githubId, liveUntilLedger: 900, perTipCap: 10n * XLM };
  chain.getTab.mockImplementation(async (owner: string) =>
    owner === 'owner-USDC'
      ? { ...tab, remaining: 82n * XLM, dailyCap: 30n * XLM, spentToday: 25_000_000n }
      : { ...tab, remaining: 4n * XLM, dailyCap: null, spentToday: 0n, perTipCap: null },
  );
  chain.getWallet.mockResolvedValue({ address: 'G', relink: undefined });
  chain.getHoldings.mockResolvedValue(new Map([['XLM', { balance: 1n, isFrozen: false }]]));
  expect((await view()).currencies).toMatchObject([
    { code: 'XLM', tab: 'open', left: '4', isDaily: false, perTip: null, arrival: 'now' },
    { code: 'USDC', left: '27.50', isDaily: true, perTip: '10', arrival: 'not_accepted' },
  ]);
  await expect(view('mina')).rejects.toThrow('OwnTip');
  await expect(view('nobody')).rejects.toThrow('NoSuchAccount');
});

test('GitHub tokens are stored encrypted, and renewed once however many ask', async () => {
  const read = async () => (await db.select().from(users).where(eq(users.id, mina.id)))[0]!;
  expect(JSON.stringify(await read())).not.toMatch(/first|refresh-1/);
  await db.update(users).set({ githubTokenExpiresAt: new Date() }).where(eq(users.id, mina.id));
  let used = 0;
  github = async () => {
    await new Promise((done) => setTimeout(done, 30));
    // GitHub takes a refresh token only once.
    return ++used === 1
      ? reply({ access_token: 'second', refresh_token: 'refresh-2', expires_in: 28_800 })
      : reply({ error: 'bad_refresh_token' });
  };
  // Each holds the row as it was before the renewal.
  const tokens = await Promise.all([1, 2, 3].map(() => login.userToken(mina)));
  expect(tokens).toEqual(['second', 'second', 'second']);
  expect(asked[0]!.body).toMatchObject({ grant_type: 'refresh_token', refresh_token: 'refresh-1' });

  await db.update(users).set({ githubTokenExpiresAt: new Date() }).where(eq(users.id, mina.id));
  await expect(extension.postTip(mina, post())).rejects.toThrow('SignInAgain');
  expect(posted()).toHaveLength(0);
});

test('the ways out to GitHub are allowed: signing in, and adding the App', async () => {
  const signIn = await import('../src/routes/auth/github/+server.ts');
  const add = await import('../src/routes/extension/add/+server.ts');
  const jar = { set: vi.fn() };
  // SvelteKit throws a plain error instead of the redirect when an address outside isn't declared.
  expect(() => signIn.GET({ url: new URL(`${HOME}/auth/github`), cookies: jar } as never)).toThrow(
    expect.objectContaining({ location: expect.stringMatching(/^https:\/\/github\.com\/login\//) }),
  );
  running.config.github!.slug = 'commend-test';
  expect(() => add.GET({} as never)).toThrow(
    expect.objectContaining({
      location: 'https://github.com/apps/commend-test/installations/new',
    }),
  );
});
