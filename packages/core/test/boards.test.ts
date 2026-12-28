import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { boardStamp, readBoard, readLine, type BoardFilter } from '../boards.ts';
import type { Db } from '../db.ts';
import { enqueue } from '../jobs.ts';
import { commands, installations, repos, tips, users } from '../schema.ts';
import { createTestDb } from './postgres.ts';

let db: Db;
beforeAll(async () => {
  db = await createTestDb();
  await db.insert(installations).values({ githubInstallationId: 1, accountLogin: 'org' });
});
beforeEach(() => db.execute(sql`truncate tips, commands, repos, users cascade`));
afterAll(() => db.$client.end());

let nextId = 1;
const person = async (login: string, more: Partial<typeof users.$inferInsert> = {}) =>
  (
    await db
      .insert(users)
      .values({ githubId: nextId++, login, ...more })
      .returning()
  )[0]!;
const repo = async (name: string, more: Partial<typeof repos.$inferInsert> = {}) => {
  const values = {
    githubRepoId: nextId++,
    installationId: 1,
    owner: 'org',
    name,
    isPrivate: false,
  };
  return (
    await db
      .insert(repos)
      .values({ ...values, ...more })
      .returning()
  )[0]!;
};

type Person = Awaited<ReturnType<typeof person>>;
type Repo = Awaited<ReturnType<typeof repo>>;
type Tip = Partial<typeof tips.$inferInsert> & { currency?: string };
async function tip(where: Repo, from: Person | null, to: Person, more: Tip = {}) {
  const { currency = 'XLM', network = 'testnet', ...values } = more;
  const [command] = await db
    .insert(commands)
    .values({
      ...{ network, source: 'web', repoId: where.id, threadNumber: 1, currency, total: 10n ** 7n },
    })
    .returning();
  await db.insert(tips).values({
    ...{ network, commandId: command!.id, chainTipId: randomUUID(), state: 'paid' },
    ...{ tipperUserId: from?.id ?? null, hidden: from === null, receiverGithubId: to.githubId },
    ...{ amount: 10n ** 7n, usdCents: 100n, ...values },
  });
}
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);

const DEFAULTS: BoardFilter = {
  ...{ board: 'repositories', sort: 'tippers', days: 30 },
  ...{ currency: null, owner: null, search: null },
};
const read = async (filter: Partial<BoardFilter> = {}, limit = 10, mine: number[] = []) =>
  readBoard(db, 'testnet', { ...DEFAULTS, ...filter }, { limit, mine });
/** "name tippers value tips" for each line. */
const lines = async (...args: Parameters<typeof read>) =>
  (await read(...args)).rows.map((row) => `${row.name} ${row.tippers} ${row.value} ${row.tips}`);

test('repositories, receivers and tippers are ranked by distinct people', async () => {
  const [one, two] = [await repo('one'), await repo('two')];
  const [ada, ben, cy] = [await person('ada'), await person('ben'), await person('cy')];
  for (let times = 0; times < 5; times++) await tip(one, ada, cy);
  await tip(two, ada, cy);
  await tip(two, ben, ada);
  expect(await lines()).toEqual(['org/two 2 2.00 2', 'org/one 1 5.00 5']);
  expect(await lines({ sort: 'value' })).toEqual(['org/one 1 5.00 5', 'org/two 2 2.00 2']);
  expect(await lines({ board: 'received' })).toEqual(['cy 1 6.00 6', 'ada 1 1.00 1']);
  expect(await lines({ board: 'given' })).toEqual(['ada 1 6.00 6', 'ben 1 1.00 1']);
});

test('a hidden tip counts towards value and tips, but shows no tipper anywhere', async () => {
  const place = await repo('one');
  const [ada, ben] = [await person('ada'), await person('ben')];
  await tip(place, ada, ben);
  await tip(place, null, ben);
  expect(await lines()).toEqual(['org/one 1 2.00 2']);
  expect(await lines({ board: 'received' })).toEqual(['ben 1 2.00 2']);
  expect(await lines({ board: 'given' })).toEqual(['ada 1 1.00 1']);
});

test('private and disconnected repositories never appear, even to whoever runs them', async () => {
  const [ada, ben] = [await person('ada'), await person('ben')];
  const secret = await repo('secret', { isPrivate: true });
  const gone = await repo('gone', { installationId: null });
  for (const place of [secret, gone]) await tip(place, ada, ben);
  const mine = [secret.githubRepoId, gone.githubRepoId];
  for (const board of ['repositories', 'received', 'given', 'mine'] as const) {
    expect(await lines({ board }, 10, mine), board).toEqual([]);
  }
  expect(await readLine(db, 'testnet', 'repositories', secret.githubRepoId)).toBeNull();
  expect(await readLine(db, 'testnet', 'received', ben.githubId)).toBeNull();
});

test('only tips that were sent and not returned count', async () => {
  const place = await repo('one');
  const [ada, ben] = [await person('ada'), await person('ben')];
  await tip(place, ada, ben);
  await tip(place, ada, ben, { state: 'held' });
  const before = await boardStamp(db, 'testnet');
  for (const state of ['submitting', 'refunded', 'failed', 'rejected', 'cancelled'] as const) {
    await tip(place, ada, ben, { state });
  }
  expect(await lines()).toEqual(['org/one 1 2.00 2']);
  expect(await boardStamp(db, 'testnet')).toBe(before);
  await db.execute(sql`update tips set state = 'refunded' where state = 'held'`);
  expect(await lines()).toEqual(['org/one 1 1.00 1']);
  expect(await boardStamp(db, 'testnet')).not.toBe(before);
});

test('a tip without a price still counts as a tip', async () => {
  const [one, two] = [await repo('one'), await repo('two')];
  const [ada, ben] = [await person('ada'), await person('ben')];
  await tip(one, ada, ben, { usdCents: null });
  await tip(two, ada, ben, { usdCents: null });
  await tip(two, ada, ben);
  expect(await lines()).toEqual(['org/two 1 1.00 2', 'org/one 0 null 1']);
  expect((await read()).unpriced).toBe(2);
  // Nobody is told that a price is missing while the worker still looks for it.
  const [first] = await db.select().from(tips).limit(1);
  await enqueue(db, 'price_tip', 'testnet', { tipId: first!.id });
  expect((await read()).unpriced).toBe(1);
  // In one currency its amount is known all the same.
  expect(await lines({ currency: 'XLM', sort: 'value' })).toEqual([
    ...['org/two 1 2 2', 'org/one 0 1 1'],
  ]);
});

test('someone counts as a tipper from five cents in total', async () => {
  const [one, two] = [await repo('one'), await repo('two')];
  const [ada, ben] = [await person('ada'), await person('ben')];
  for (const usdCents of [2n, 3n]) await tip(one, ada, ben, { usdCents });
  await tip(two, ada, ben, { usdCents: 4n });
  expect(await lines()).toEqual(['org/one 1 0.05 2', 'org/two 0 0.04 1']);
});

test('ties go to value, then tips, then name, the same way every time', async () => {
  const people = await Promise.all(['zed', 'Bea', 'ann', 'cat', 'dan'].map((name) => person(name)));
  const [zed, bea, ann, cat, dan] = people as [Person, Person, Person, Person, Person];
  const giver = await person('giver');
  const place = await repo('one');
  await tip(place, giver, zed, { usdCents: 300n });
  for (const usdCents of [100n, 100n]) await tip(place, giver, cat, { usdCents });
  await tip(place, giver, dan, { usdCents: 200n });
  await tip(place, giver, bea);
  await tip(place, giver, ann);
  const order = ['zed 1 3.00 1', 'cat 1 2.00 2', 'dan 1 2.00 1', 'ann 1 1.00 1', 'Bea 1 1.00 1'];
  for (let times = 0; times < 3; times++) {
    expect(await lines({ board: 'received' })).toEqual(order);
    await db.execute(sql`update tips set reason = 'moved on disk' where usd_cents = 100`);
  }
  expect((await read({ board: 'received' })).rows.map(({ rank }) => rank)).toEqual([1, 2, 3, 4, 5]);
  const { rows, hasMore } = await read({ board: 'received' }, 2);
  expect([rows.length, hasMore]).toEqual([2, true]);
});

test('each network has its own board', async () => {
  const place = await repo('one');
  const [ada, ben] = [await person('ada'), await person('ben')];
  await tip(place, ada, ben, { network: 'mainnet' });
  expect(await lines()).toEqual([]);
  expect((await readBoard(db, 'mainnet', DEFAULTS, { limit: 10 })).rows).toHaveLength(1);
  expect(await readLine(db, 'testnet', 'received', ben.githubId)).toBeNull();
});

test('period, currency, owner and search', async () => {
  const [one, two] = [await repo('one'), await repo('100%_real', { owner: 'Other' })];
  const [ada, ben] = [await person('ada'), await person('ben')];
  await tip(one, ada, ben, { createdAt: daysAgo(3) });
  await tip(one, ada, ben, { createdAt: daysAgo(10), currency: 'USDC' });
  await tip(two, ada, ben, { createdAt: daysAgo(40) });
  expect(await lines({ days: 7 })).toEqual(['org/one 1 1.00 1']);
  expect(await lines({ days: 30 })).toEqual(['org/one 1 2.00 2']);
  expect(await lines({ days: null })).toEqual(['org/one 1 2.00 2', 'Other/100%_real 1 1.00 1']);
  expect(await lines({ currency: 'USDC' })).toEqual(['org/one 1 1 1']);
  expect(await lines({ days: null, owner: 'other' })).toEqual(['Other/100%_real 1 1.00 1']);
  expect(await lines({ days: null, owner: 'nobody' })).toEqual([]);
  // A search finds a line without changing its rank, and `%` is only a character.
  const { rows } = await read({ days: null, search: '0%_R' });
  expect(rows.map(({ name, rank }) => [name, rank])).toEqual([['Other/100%_real', 2]]);
  expect(await lines({ days: null, search: 'o%e' })).toEqual([]);
});

test('my repositories include those without tips, and nobody else has them', async () => {
  const [one, two] = [await repo('one'), await repo('two')];
  await repo('not-mine');
  const [ada, ben] = [await person('ada'), await person('ben')];
  await tip(two, ada, ben);
  const mine = [one.githubRepoId, two.githubRepoId];
  expect(await lines({ board: 'mine' }, 10, mine)).toEqual([
    'org/two 1 1.00 1',
    'org/one 0 null 0',
  ]);
  expect(await lines({ board: 'mine' })).toEqual([]);
});

test('a deleted account has no line, and its tips still count for the repository', async () => {
  const place = await repo('one');
  const [ada, ben] = [await person('ghost', { deletedAt: new Date() }), await person('ben')];
  await tip(place, ada, ben);
  expect(await lines({ board: 'given' })).toEqual([]);
  expect(await lines()).toEqual(['org/one 1 1.00 1']);
});
