import { asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { Db } from '../db.ts';
import { commands, depositRequests, repos, tipEvents, tips, tipState } from '../schema.ts';
import { canMove, transition, type TipState } from '../states.ts';
import { createTestDb } from './postgres.ts';

let db: Db;
let commandId: string;

beforeAll(async () => {
  db = await createTestDb();
  const [repo] = await db
    .insert(repos)
    .values({ githubRepoId: 1, owner: 'mina', name: 'court', isPrivate: false })
    .returning();
  const [command] = await db
    .insert(commands)
    .values({
      ...{ network: 'testnet', source: 'qr', repoId: repo!.id, threadNumber: 1 },
      ...{ currency: 'XLM', total: 1n },
    })
    .returning();
  commandId = command!.id;
});
afterAll(() => db.$client.end());

const createTip = async (state: TipState) => {
  const [tip] = await db
    .insert(tips)
    .values({ network: 'testnet', commandId, receiverGithubId: 2, amount: 1n, state })
    .returning();
  return tip!.id;
};
const read = async (id: string) => {
  const [tip] = await db.select().from(tips).where(eq(tips.id, id));
  const events = await db
    .select()
    .from(tipEvents)
    .where(eq(tipEvents.tipId, id))
    .orderBy(asc(tipEvents.id));
  return { ...tip!, history: events.map(({ fromState, toState }) => `${fromState}>${toState}`) };
};

test('the legal moves are exactly those in PRD section 7', () => {
  const all = tipState.enumValues;
  const legal = all.flatMap((from) =>
    all.filter((to) => canMove(from, to)).map((to) => `${from} > ${to}`),
  );
  expect(legal).toEqual([
    'received > verifying',
    ...['awaiting_tab', 'awaiting_merge', 'awaiting_signature', 'awaiting_deposit'].map(
      (to) => `verifying > ${to}`,
    ),
    ...['verifying > submitting', 'verifying > rejected'],
    ...['awaiting_tab', 'awaiting_merge', 'awaiting_signature', 'awaiting_deposit'].flatMap(
      (from) => [`${from} > submitting`, `${from} > cancelled`],
    ),
    ...['submitting > held', 'submitting > paid', 'submitting > failed'],
    ...['held > paid', 'held > refunded'],
    'cancelled > submitting',
  ]);
});

test('a move changes the tip and writes its audit row', async () => {
  const id = await createTip('submitting');
  await transition(db, id, 'submitting', 'held');
  await transition(db, id, 'held', 'paid');
  expect(await read(id)).toMatchObject({
    state: 'paid',
    history: ['submitting>held', 'held>paid'],
  });
});

test('an illegal move throws and changes nothing', async () => {
  const id = await createTip('paid');
  await expect(transition(db, id, 'paid', 'refunded')).rejects.toThrow("can't go from paid");
  await expect(transition(db, id, 'held', 'refunded')).rejects.toThrow('is not held');
  expect(await read(id)).toMatchObject({ state: 'paid', history: [] });
});

test('of two moves at the same moment, one wins', async () => {
  const id = await createTip('submitting');
  const outcomes = await Promise.allSettled([
    transition(db, id, 'submitting', 'paid'),
    transition(db, id, 'submitting', 'failed'),
  ]);
  expect(outcomes.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
  expect((await read(id)).history).toHaveLength(1);
});

test("a move is undone with the caller's transaction", async () => {
  const id = await createTip('held');
  const work = db.transaction(async (tx) => {
    await transition(tx, id, 'held', 'paid');
    throw new Error('later step failed');
  });
  await expect(work).rejects.toThrow('later step failed');
  expect(await read(id)).toMatchObject({ state: 'held', history: [] });
});

test('only a late QR deposit can revive a cancelled tip', async () => {
  const id = await createTip('cancelled');
  await expect(transition(db, id, 'cancelled', 'submitting')).rejects.toThrow('Only a QR tip');
  await db.insert(depositRequests).values({
    ...{ network: 'testnet', tipId: id, memo: '1', expectedAmount: 1n, shownUntil: new Date() },
  });
  await transition(db, id, 'cancelled', 'submitting');
  expect((await read(id)).state).toBe('submitting');
});
