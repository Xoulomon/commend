import { asc, eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, test } from 'vitest';
import { fakeGitHub, people, samplePullRequest } from '../../fixtures/github.ts';
import {
  comment,
  github,
  networks,
  seed,
  statesOf,
  tipsOf,
} from '../../../apps/worker/test/setup.ts';
import { receiveComment, verifyCommand } from '../commands.ts';
import type { Db } from '../db.ts';
import { commentTipId } from '../ids.ts';
import { formatAmount } from '../money.ts';
import { commands, jobs, repos, tipEvents, tips, users } from '../schema.ts';
import { createTestDb } from './postgres.ts';

let db: Db;
let repo: typeof repos.$inferSelect;
const opened: Db[] = [];

beforeEach(async () => {
  db = await createTestDb();
  opened.push(db);
  repo = await seed(db);
});
afterAll(() => Promise.all(opened.map((each) => each.$client.end())));

const receive = (body: string, change = {}) =>
  receiveComment(db, networks, repo, {
    ...{ id: 500, body, author: people.mina, threadNumber: samplePullRequest },
    writtenAt: new Date(),
    ...change,
  });
const errorOf = async (id: string) =>
  (await db.select().from(commands).where(eq(commands.id, id)))[0]!.errorCode;

describe('receiving a comment', () => {
  test('each command is recorded and queued once, however often it is delivered', async () => {
    await receive('/tip @tunde 5\nand\n/tip @ada 2 USDC for the review');
    await receive('/tip @tunde 5\nand\n/tip @ada 2 USDC for the review');
    const rows = await db.select().from(commands).orderBy(asc(commands.commandIndex));
    expect(rows).toMatchObject([
      { commandIndex: 0, target: '@tunde', currency: 'XLM', total: 50_000_000n, note: null },
      { commandIndex: 1, target: '@ada', currency: 'USDC', note: 'the review' },
    ]);
    expect(await db.$count(jobs)).toBe(2);
  });

  test('bots, plain comments and a network that is off record nothing', async () => {
    await receive('/tip @tunde 5', { author: { ...people.mina, isPerson: false } });
    await receive('Nice work');
    repo = { ...repo, network: 'mainnet' };
    await receive('/tip @tunde 5');
    expect(await db.$count(commands)).toBe(0);
    expect(await db.$count(users)).toBe(0);
  });

  test('a comment from before a switch of network sends nothing, however late it comes', async () => {
    repo = { ...repo, networkChangedAt: new Date('2026-12-29T12:00:00.500Z') };
    await receive('/tip @tunde 5', { id: 1, writtenAt: new Date('2026-12-29T11:59:00Z') });
    await receive('/tip @tunde 5', { id: 2, writtenAt: new Date('2026-12-29T12:00:01Z') });
    const rows = await db.select().from(commands).orderBy(asc(commands.commentId));
    expect(rows.map(({ errorCode }) => errorCode)).toEqual(['NetworkChanged', null]);
    expect(await db.$count(jobs, eq(jobs.kind, 'verify_command'))).toBe(1);
  });

  test('a bad line is kept for the reply and the good one still counts', async () => {
    const parsed = await receive('/tip tunde 5\n/tip @ada 5');
    expect(parsed.map(({ ok }) => ok)).toEqual([false, true]);
    expect(await db.select().from(commands).orderBy(asc(commands.commandIndex))).toMatchObject([
      { commandIndex: 0, errorCode: 'NeedsAt', target: null, total: null },
      { commandIndex: 1, errorCode: null, target: '@ada' },
    ]);
    const kinds = (await db.select().from(jobs)).map(({ kind }) => kind);
    expect(kinds.sort()).toEqual(['update_thread_comment', 'verify_command']);
  });
});

describe('verifying a command', () => {
  test('a contributor gets a tip with its reason and a full history', async () => {
    const id = await comment(db, repo, '/tip @ada 5');
    const [tip] = await tipsOf(db, id);
    expect(tip).toMatchObject({
      ...{ state: 'submitting', reason: 'Reviewed #42', amount: 50_000_000n },
      ...{ receiverGithubId: people.ada.id, hidden: false },
    });
    const history = await db.select().from(tipEvents).orderBy(asc(tipEvents.id));
    expect(history.map(({ toState }) => toState)).toEqual(['verifying', 'submitting']);
  });

  test('a team tip becomes one tip per person', async () => {
    const id = await comment(db, repo, '/tip team 10');
    const rows = await tipsOf(db, id);
    expect(rows.map((tip) => [tip.receiverGithubId, formatAmount(tip.amount), tip.state])).toEqual([
      [people.tunde.id, '3.3333334', 'submitting'],
      [people.ada.id, '3.3333333', 'submitting'],
      [people.kofi.id, '3.3333333', 'submitting'],
    ]);
    expect(new Set(rows.map((tip) => tip.chainTipId)).size).toBe(3);
  });

  test('refusals say why and queue no payment', async () => {
    const tell = async (body: string) => {
      const id = await comment(db, repo, body);
      return (await errorOf(id)) ?? (await statesOf(db, id))[0];
    };
    expect(await tell('/tip @mina 5')).toBe('OwnTip');
    expect(await tell('/tip @nobody 5')).toBe('NoSuchAccount');
    expect(await tell('/tip team 0.2')).toBe('BelowMinimum');
    expect(await tell('/tip @ada 0.09')).toBe('BelowMinimum');

    await receive('/tip @outsider 5', { id: 900 });
    const [command] = await db.select().from(commands).where(eq(commands.commentId, 900));
    const outsider = fakeGitHub([{ ...people.sam, id: 1, login: 'outsider' }]);
    await verifyCommand(db, outsider, command!.id);
    expect(await statesOf(db, command!.id)).toEqual(['NotAContributor']);
    expect(await db.$count(jobs, eq(jobs.kind, 'submit_tip'))).toBe(0);
  });

  test('without a Tab the tip waits', async () => {
    const id = await comment(db, repo, '/tip @ada 5 USDC');
    expect(await statesOf(db, id)).toEqual(['awaiting_tab']);
  });

  test('verifying twice, even at once, creates the tip once', async () => {
    const id = await comment(db, repo, '/tip @ada 5');
    await Promise.all([verifyCommand(db, github, id), verifyCommand(db, github, id)]);
    expect(await db.$count(tips)).toBe(1);
  });

  test('the sixth tip to one person in a thread in a day is refused', async () => {
    for (let count = 0; count < 5; count++) {
      expect(await statesOf(db, await comment(db, repo, '/tip @ada 1'))).toEqual(['submitting']);
    }
    expect(await errorOf(await comment(db, repo, '/tip @ada 1'))).toBe('RateLimited');
    // A team tip can't get around it either.
    expect(await errorOf(await comment(db, repo, '/tip team 10'))).toBe('RateLimited');
    expect(await statesOf(db, await comment(db, repo, '/tip @kofi 1'))).toEqual(['submitting']);
  });

  test('a tip that paid nobody does not use up the five a day', async () => {
    for (const state of ['failed', 'cancelled', 'rejected'] as const) {
      const id = await comment(db, repo, '/tip @ada 1');
      await statesOf(db, id);
      await db.update(tips).set({ state }).where(eq(tips.commandId, id));
    }
    for (let count = 0; count < 5; count++) {
      expect(await statesOf(db, await comment(db, repo, '/tip @ada 1'))).toEqual(['submitting']);
    }
    expect(await errorOf(await comment(db, repo, '/tip @ada 1'))).toBe('RateLimited');
  });

  test('the twenty-first command in an hour is refused', async () => {
    const [mina] = await db.select().from(users).where(eq(users.githubId, people.mina.id));
    const tipper =
      mina ??
      (await db.insert(users).values({ githubId: people.mina.id, login: 'mina' }).returning())[0]!;
    const earlier = (count: number, minutes: number) =>
      db.insert(commands).values(
        Array.from({ length: count }, (_, index) => ({
          ...({ network: 'testnet', source: 'comment', repoId: repo.id, threadNumber: 1 } as const),
          ...{ commentId: minutes * 1000 + index, commandIndex: 0, target: '@x', total: 1n },
          ...{ tipperUserId: tipper.id, currency: 'XLM' },
          createdAt: new Date(Date.now() - minutes * 60_000),
        })),
      );
    await earlier(30, 61);
    await earlier(19, 10);
    expect(await errorOf(await comment(db, repo, '/tip @ada 1'))).toBeNull();
    expect(await errorOf(await comment(db, repo, '/tip @ada 1'))).toBe('RateLimited');
  });
});

test('tip IDs differ when any part does, however the digits fall', () => {
  const ids = [
    commentTipId('testnet', 12, 3, 4),
    commentTipId('testnet', 1, 23, 4),
    commentTipId('testnet', 12, 34, 4),
    commentTipId('mainnet', 12, 3, 4),
  ];
  expect(new Set(ids).size).toBe(4);
  expect(commentTipId('testnet', 12, 3, 4)).toBe(ids[0]);
  expect(ids[0]).toMatch(/^[0-9a-f]{64}$/);
});
