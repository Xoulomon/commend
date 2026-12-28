import type { Db } from '@commend/core/db';
import { commands, repos, sessions, tips, users } from '@commend/core/schema';
import { people, sampleRepo } from '@commend/fixtures/github';
import type { Cookies, RequestEvent } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createTestDb } from '../../../packages/core/test/postgres.ts';

let db: Db;
let hooks: typeof import('../src/hooks.server.ts');
let session: typeof import('../src/lib/server/session.ts');
let account: typeof import('../src/lib/server/account.ts');

/** The browser's side: it keeps what it is told to. */
function cookieJar() {
  const kept = new Map<string, string>();
  const jar = {
    get: (name: string) => kept.get(name),
    set: (name: string, value: string) => void kept.set(name, value),
    delete: (name: string) => void kept.delete(name),
  } as unknown as Cookies;
  return { jar, kept };
}

beforeAll(async () => {
  db = await createTestDb();
  Object.assign(process.env, {
    ...{ APP_URL: 'http://localhost:3000', SESSION_SECRET: 'a test secret' },
    DATABASE_URL: `${process.env.TEST_POSTGRES}/${db.$client.options.database}`,
  });
  hooks = await import('../src/hooks.server.ts');
  session = await import('../src/lib/server/session.ts');
  account = await import('../src/lib/server/account.ts');
});
afterAll(async () => {
  const { app } = await import('../src/lib/server/app.ts');
  await Promise.all([db.$client.end(), app().db.$client.end()]);
});

const person = async ({ id: githubId, login } = people.mina) =>
  (await db.insert(users).values({ githubId, login, avatarUrl: 'picture' }).returning())[0]!;

async function ask(method: string, path: string, origin?: string) {
  const url = new URL(path, 'http://localhost:3000');
  const request = new Request(url, { method, headers: origin ? { origin } : {} });
  const event = { request, url, cookies: cookieJar().jar, locals: {} } as unknown as RequestEvent;
  return hooks.handle({ event, resolve: async () => new Response('reached') });
}

test('a write must come from our own pages, except a webhook', async () => {
  for (const origin of [undefined, 'https://evil.example', 'http://localhost:3001']) {
    expect((await ask('POST', '/api/testnet/transactions', origin)).status).toBe(403);
    expect((await ask('DELETE', '/api/me', origin)).status).toBe(403);
  }
  expect((await ask('POST', '/api/testnet/tips', 'http://localhost:3000')).status).toBe(200);
  expect((await ask('POST', '/webhooks/github')).status).toBe(200);
  expect((await ask('GET', '/testnet')).status).toBe(200);
});

test('a session is stored only as a hash, and ends when it is ended', async () => {
  const user = await person();
  const { jar, kept } = cookieJar();
  await session.startSession(jar, user.id);
  const [token] = kept.values();
  const [stored] = await db.select().from(sessions);
  expect(JSON.stringify(stored)).not.toContain(token);
  expect((await session.readSession(jar))?.id).toBe(user.id);
  const forged = cookieJar();
  forged.jar.set([...kept.keys()][0]!, `${token}x`, { path: '/' });
  expect(await session.readSession(forged.jar)).toBeNull();

  await db.update(sessions).set({ expiresAt: new Date(Date.now() - 1000) });
  expect(await session.readSession(jar)).toBeNull();
});

test('after signing in, people go only to our own pages', () => {
  expect(session.safePath('/testnet/settings/sending')).toBe('/testnet/settings/sending');
  for (const wrong of [null, 'https://evil.example', '//evil.example', '/\\evil.example', 'x']) {
    expect(session.safePath(wrong)).toBe('/');
  }
});

test('deleting an account removes the person and keeps the tips', async () => {
  const user = await person(people.tunde);
  const { jar } = cookieJar();
  await session.startSession(jar, user.id);
  const [repo] = await db
    .insert(repos)
    .values({ ...sampleRepo, installationId: null, isPrivate: false })
    .returning();
  const base = {
    network: 'testnet' as const,
    target: '@ada',
    currency: 'XLM',
    total: 1n,
    note: 'private words',
  };
  const [command] = await db
    .insert(commands)
    .values({
      ...base,
      repoId: repo!.id,
      threadNumber: 1,
      source: 'comment',
      commentId: 1,
      commandIndex: 0,
      tipperUserId: user.id,
    })
    .returning();
  await db.insert(tips).values({
    ...{ network: 'testnet', commandId: command!.id, tipperUserId: user.id, amount: 1n },
    ...{ receiverGithubId: people.ada.id, state: 'paid' as const },
  });
  await account.deleteAccount(user);

  const [left] = await db.select().from(users).where(eq(users.id, user.id));
  expect(left).toMatchObject({ login: 'ghost', avatarUrl: null, githubTokenEncrypted: null });
  expect(left!.githubId).toBeLessThan(0);
  expect((await db.select().from(commands))[0]!.note).toBeNull();
  expect(await db.$count(tips)).toBe(1);
  expect(await session.readSession(jar)).toBeNull();
  // Coming back is a new start.
  expect((await person(people.tunde)).id).not.toBe(user.id);
});
