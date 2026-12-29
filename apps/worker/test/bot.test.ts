/** The whole path, through the real job loop: a webhook in, a payment and one comment out. */
import type { Chain } from '@commend/core/chain';
import type { Db } from '@commend/core/db';
import { commands, tabs, threadComments, tips } from '@commend/core/schema';
import { storeDelivery } from '@commend/core/webhooks';
import { fakeGitHub, people, samplePullRequest, sampleRepo } from '@commend/fixtures/github';
import { afterAll, describe, expect, test, vi, type TestContext } from 'vitest';
import { createTestDb } from '../../../packages/core/test/postgres.ts';
import { runWorker } from '../worker.ts';
import { FakeLedger, networks, openTab } from './setup.ts';

const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
afterAll(() => quiet.mockRestore());

/** Each test has its own database, ledger and GitHub, so that they can wait side by side. The hook
 * must come from the test itself: the global one can attach to a neighbour. */
async function setUp({ onTestFinished }: TestContext) {
  const db: Db = await createTestDb();
  const ledger = new FakeLedger();
  ledger.linked.add(people.tunde.id);
  const github = fakeGitHub();
  const stop = new AbortController();
  let worker: Promise<void> | undefined;

  function start(change: Partial<Chain> = {}) {
    const chain: Chain = {
      ...ledger.chain(),
      getEvents: async () => ({ events: [], cursor: '0', more: false }),
      getPrice: async () => ({ price: 10n ** 13n, at: new Date() }),
      prepareExtension: async () => null,
      ...change,
    };
    const { signal } = stop;
    const appUrl = 'https://commend.test';
    worker = runWorker({ db, chains: [chain], github, networks, appUrl, signal });
  }
  onTestFinished(async () => {
    stop.abort();
    await worker;
    await db.$client.end();
  });

  const say = (id: number, body: string, delivery = `delivery-${id}`) =>
    storeDelivery(db, delivery, 'issue_comment', {
      ...{ action: 'created', installation: { id: 7 }, issue: { number: samplePullRequest } },
      comment: {
        ...{ id, body, created_at: new Date().toISOString() },
        user: { ...people.mina, type: 'User' },
      },
      repository: {
        ...{ id: sampleRepo.githubRepoId, name: sampleRepo.name, private: false },
        ...{ full_name: 'mina/centre-court', owner: { login: 'mina' } },
      },
    });
  const text = () => [...github.comments.values()].map(({ body }) => body).join('\n=====\n');
  const shows = (...parts: string[]) =>
    vi.waitFor(() => parts.forEach((part) => expect(text()).toContain(part)), { timeout: 12_000 });
  const reactionsTo = (id: number) =>
    github.reactions.flatMap(({ commentId, reaction }) => (commentId === id ? [reaction] : []));
  return { db, ledger, github, start, say, text, shows, reactionsTo };
}

describe.concurrent('from webhook to reply', { timeout: 20_000 }, () => {
  test('the same delivery twice, and the same comment in two deliveries, make one tip', async (context) => {
    const { db, ledger, start, say, shows, reactionsTo } = await setUp(context);
    await openTab(db);
    await say(1, '/tip @tunde 5');
    await say(1, '/tip @tunde 5');
    await say(1, '/tip @tunde 5', 'another');
    start();
    await shows('@mina tipped @tunde 5 XLM. Paid.');
    await vi.waitFor(() => expect(reactionsTo(1)).toEqual(['eyes', 'rocket']));
    await say(1, '/tip @tunde 5');
    await say(2, '/tip @ada 1');
    await shows('@mina tipped @ada 1 XLM.');
    expect(ledger.payments).toHaveLength(2);
    expect(await db.$count(tips)).toBe(2);
  });

  test('three tips at once leave one bot comment with three lines', async (context) => {
    const { db, github, start, say, text, shows } = await setUp(context);
    const { createComment } = github;
    // Slow, as GitHub is. Without a lock the second tip would find no comment and post its own.
    github.createComment = async (...args) => {
      await new Promise((resolve) => setTimeout(resolve, 700));
      return createComment(...args);
    };
    await openTab(db);
    await Promise.all([say(1, '/tip @tunde 1'), say(2, '/tip @ada 2'), say(3, '/tip team 9')]);
    start();
    await shows('@tunde 1 XLM. Paid.', "@ada, it's waiting for you", '@mina split 9 XLM: @tunde 3');
    expect(github.comments.size).toBe(1);
    expect(text().match(/testnet, no real value/g)).toHaveLength(3);
    // The comment is on GitHub a moment before its ID is saved.
    await vi.waitFor(async () => expect(await db.$count(threadComments)).toBe(1));
  });

  test('refusals and unreadable commands are answered and get 😕', async (context) => {
    const { db, ledger, github, start, say, shows, reactionsTo } = await setUp(context);
    await openTab(db);
    ledger.refuse = () => 'AbovePerTipCap';
    ledger.tab = {
      ...{ githubId: people.mina.id, remaining: 9n, liveUntilLedger: 9, spentToday: 0n },
      ...{ perTipCap: 200_000_000n, dailyCap: null },
    };
    await say(1, '/tip @tunde 50');
    await say(2, '/tip tunde 5');
    await say(3, '/tip @nobody 5');
    start();
    await shows('your limit of 20 XLM per tip', 'needs an @ in front', '@&#8203;nobody on GitHub');
    await vi.waitFor(() =>
      expect([1, 2, 3].map((id) => reactionsTo(id).at(-1))).toEqual(Array(3).fill('confused')),
    );
    expect(github.comments.size).toBe(1);
    expect(ledger.payments).toEqual([]);
  });

  test('without a Tab the tip waits, then goes out once one opens', async (context) => {
    const { db, ledger, github, start, say, text, shows } = await setUp(context);
    await say(1, '/tip team 9');
    start();
    await shows('@mina, open a Tab to send this tip', '24 hours');
    expect(ledger.payments).toEqual([]);
    await openTab(db);
    await shows('@mina split 9 XLM');
    expect(ledger.payments).toHaveLength(3);
    expect(github.comments.size).toBe(1);
    expect(text()).not.toContain('open a Tab');
  });

  test('after a day without a Tab the tip is dropped, and a later Tab pays nothing', async (context) => {
    const { db, ledger, start, say, shows } = await setUp(context);
    await say(1, '/tip team 9');
    start();
    await shows('open a Tab');
    await db.update(tips).set({ createdAt: new Date(Date.now() - 25 * 3_600_000) });
    await shows('no Tab was opened within 24 hours');
    await openTab(db);
    await say(2, '/tip @tunde 1');
    await shows('Paid.');
    expect(ledger.payments).toHaveLength(1);
  });

  test('trouble with Stellar is said, then replaced by the result', async (context) => {
    const { db, ledger, start, say, text, shows } = await setUp(context);
    await openTab(db);
    let isDown = true;
    const { prepare } = ledger.chain();
    await say(1, '/tip @tunde 5');
    start({ prepare: (call) => (isDown ? Promise.reject(new Error('Down')) : prepare(call)) });
    await shows("Stellar isn't responding. We'll keep trying; you won't be charged twice.");
    isDown = false;
    await shows('Paid.');
    expect(text()).not.toContain('responding');
    expect(ledger.payments).toHaveLength(1);
  });

  test('a lost answer or a lost ID leads back to the same comment, a deleted one is replaced', async (context) => {
    const { db, github, start, say, shows } = await setUp(context);
    await openTab(db);
    const { createComment } = github;
    github.createComment = async (...args) => {
      await createComment(...args);
      github.createComment = createComment;
      throw new Error('The answer was lost');
    };
    await say(1, '/tip @tunde 1');
    start();
    await vi.waitFor(async () => expect(await db.$count(threadComments)).toBe(1), {
      timeout: 9000,
    });
    expect(github.comments.size).toBe(1);

    github.comments.clear();
    await say(2, '/tip @tunde 2');
    await shows('@tunde 1 XLM', '@tunde 2 XLM');
    expect(github.comments.size).toBe(1);
  });

  test('other threads and repositories never show up in a reply', async (context) => {
    const { db, start, say, text, shows } = await setUp(context);
    await openTab(db);
    await say(1, '/tip @tunde 1');
    start();
    await shows('Paid.');
    await db.update(commands).set({ threadNumber: 7 });
    await say(2, '/tip @tunde 2');
    await shows('@tunde 2 XLM');
    expect(text()).not.toContain('@tunde 1 XLM');
    expect(await db.$count(tabs)).toBe(1);
  });
});
