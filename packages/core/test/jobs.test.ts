import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { messageOf, type Db } from '../db.ts';
import { claimJob, enqueue, finishJob, repeatJob, retryJob, withLease } from '../jobs.ts';
import { jobs } from '../schema.ts';
import { createTestDb } from './postgres.ts';

let db: Db;
beforeAll(async () => {
  db = await createTestDb();
});
beforeEach(() => db.delete(jobs));
afterAll(() => db.$client.end());

const add = (commandId: string) => enqueue(db, 'submit_tip', 'testnet', { commandId });
const claim = () => claimJob(db, ['submit_tip'], ['testnet']);
/** Seconds until the job is due or its lease ends. */
const secondsTo = async (column: 'run_at' | 'locked_until') => {
  const [row] = await db.execute<{ seconds: number }>(
    sql`select extract(epoch from ${sql.identifier(column)} - now())::float as seconds from ${jobs}`,
  );
  return row!.seconds;
};

test('the same work is queued once', async () => {
  await add('a');
  await add('a');
  await add('b');
  await enqueue(db, 'submit_tip', 'mainnet', { commandId: 'a' });
  expect(await db.$count(jobs)).toBe(3);
});

test('ten workers never take the same job', async () => {
  for (let index = 0; index < 8; index++) await add(`${index}`);
  const taken = await Promise.all(Array.from({ length: 10 }, claim));
  const ids = taken.flatMap((job) => (job ? [job.id] : []));
  expect(ids).toHaveLength(8);
  expect(new Set(ids).size).toBe(8);
});

test('a job goes only to a worker for its kind and network', async () => {
  await add('a');
  expect(await claimJob(db, ['price_tip'], ['testnet'])).toBeUndefined();
  expect(await claimJob(db, ['submit_tip'], ['mainnet'])).toBeUndefined();
  expect((await claim())?.payload).toEqual({ network: 'testnet', commandId: 'a' });
});

test('a failed job waits longer each time and keeps its error', async () => {
  await add('a');
  for (const seconds of [5, 20, 80, 320]) {
    const job = (await claim())!;
    await retryJob(db, job, 'RPC is down');
    expect(await secondsTo('run_at')).toBeCloseTo(seconds, 0);
    expect(await claim()).toBeUndefined();
    await db.update(jobs).set({ runAt: sql`now()` });
  }
  expect(await claim()).toMatchObject({ attempts: 5, lastError: 'RPC is down' });
});

test("a killed worker's job is taken over when its lease ends", async () => {
  await add('a');
  const first = (await claim())!;
  expect(await claim()).toBeUndefined();
  expect(await secondsTo('locked_until')).toBeCloseTo(30, 0);
  await db.update(jobs).set({ lockedUntil: sql`now() - interval '1 second'` });
  const second = (await claim())!;
  expect(second.id).toBe(first.id);

  // The first worker was only slow. It no longer has a say.
  await finishJob(db, first);
  await retryJob(db, first, 'late');
  expect(await db.select().from(jobs)).toMatchObject([{ attempts: 2, lastError: null }]);
  await finishJob(db, second);
  expect(await db.$count(jobs)).toBe(0);
});

test('a lease is renewed while the work runs', async () => {
  await add('a');
  const job = (await claim())!;
  await db.update(jobs).set({ lockedUntil: sql`now() + interval '12 seconds'` });
  // Only the renewal timer is faked. The database is real.
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  try {
    await withLease(db, job, async () => {
      vi.advanceTimersByTime(10_000);
      await vi.waitFor(async () => expect(await secondsTo('locked_until')).toBeGreaterThan(25));
    });
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

test('a recurring job comes back with its count reset', async () => {
  await enqueue(db, 'index_events', 'testnet', {});
  const job = (await claimJob(db, ['index_events'], ['testnet']))!;
  await repeatJob(db, job, 60);
  expect(await db.select().from(jobs)).toMatchObject([{ attempts: 0, lockedUntil: null }]);
  expect(await secondsTo('run_at')).toBeCloseTo(60, 0);
});

test("a failed query is logged without its parameters, which can lead to a hidden tip's payer", async () => {
  const error: Error = await db.execute(sql`select ${'123456789012'} from nowhere`).then(
    () => expect.unreachable(),
    (reason) => reason,
  );
  expect(error.message).toContain('123456789012');
  expect(messageOf(error)).toBe('Failed query: relation "nowhere" does not exist');
});
