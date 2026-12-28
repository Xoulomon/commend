import type { Chain } from '@commend/core/chain';
import type { Db } from '@commend/core/db';
import { jobs, repos, submissions, tabs, tips } from '@commend/core/schema';
import { people } from '@commend/fixtures/github';
import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, test } from 'vitest';
import { createTestDb } from '../../../packages/core/test/postgres.ts';
import { giveUpOnTips, resumeSubmissions, submitTips } from '../submitter.ts';
import { comment, FakeLedger, seed, statesOf, submissionsOf, tipsOf } from './setup.ts';

let db: Db;
let repo: typeof repos.$inferSelect;
let ledger: FakeLedger;
let chain: Chain;
const opened: Db[] = [];

beforeEach(async () => {
  db = await createTestDb();
  opened.push(db);
  repo = await seed(db);
  ledger = new FakeLedger();
  ledger.linked.add(people.tunde.id);
  chain = ledger.chain();
});
afterAll(() => Promise.all(opened.map((each) => each.$client.end())));

const submit = (commandId: string, using = chain) => submitTips({ db, chain: using }, commandId);

describe('sending', () => {
  test('a linked person is paid, anyone else is held, and both are priced', async () => {
    const paid = await comment(db, repo, '/tip @tunde 5');
    const held = await comment(db, repo, '/tip @ada 5');
    await submit(paid);
    await submit(held);
    expect([...(await statesOf(db, paid)), ...(await statesOf(db, held))]).toEqual([
      'paid',
      'held',
    ]);
    expect(ledger.payments).toHaveLength(2);
    expect(await db.$count(jobs, eq(jobs.kind, 'price_tip'))).toBe(2);
  });

  test('a team shares one transaction', async () => {
    const id = await comment(db, repo, '/tip team 10');
    await submit(id);
    const rows = await tipsOf(db, id);
    expect(rows.map(({ state }) => state)).toEqual(['paid', 'held', 'held']);
    expect(new Set(rows.map(({ submissionId }) => submissionId)).size).toBe(1);
    expect(ledger.sent).toHaveLength(1);
  });

  test('hash and envelope are committed before the network sees them', async () => {
    const id = await comment(db, repo, '/tip @tunde 5');
    let saved: unknown;
    ledger.onSend = () => 'accept';
    const watched: Chain = {
      ...chain,
      send: async (envelope) => {
        // Another connection, so only committed rows are visible.
        saved = await db.select().from(submissions);
        return chain.send(envelope);
      },
    };
    await submit(id, watched);
    expect(saved).toMatchObject([{ status: 'pending', txHash: ledger.sent[0] }]);
  });

  test('two workers at once pay once', async () => {
    const id = await comment(db, repo, '/tip @tunde 5');
    await Promise.all([submit(id), submit(id), submit(id)]);
    expect(ledger.payments).toHaveLength(1);
    expect(await submissionsOf(db)).toEqual(['succeeded']);
  });

  test.each(['AbovePerTipCap', 'AboveDailyCap', 'AboveBudget', 'TabMissing', 'Paused'])(
    'a refusal by the contract, %s, fails at once and sends nothing',
    async (code) => {
      const id = await comment(db, repo, '/tip team 10');
      ledger.refuse = () => code;
      await submit(id);
      expect(await statesOf(db, id)).toEqual([code, code, code]);
      expect(ledger.sent).toEqual([]);
    },
  );

  test('a cap is recorded as it was, with what was left, for the reply', async () => {
    const tab = { githubId: people.mina.id, liveUntilLedger: 9, spentToday: 275n };
    ledger.tab = { ...tab, remaining: 12n, perTipCap: 100n, dailyCap: 300n };
    const limits = async (code: string) => {
      ledger.refuse = () => code;
      const id = await comment(db, repo, '/tip @tunde 5');
      await submit(id);
      const [tip] = await tipsOf(db, id);
      return [tip!.errorLimit, tip!.errorLeft];
    };
    expect(await limits('AbovePerTipCap')).toEqual([100n, null]);
    expect(await limits('AboveDailyCap')).toEqual([300n, 25n]);
    expect(await limits('AboveBudget')).toEqual([null, 12n]);
    ledger.tab.dailyCap = 200n;
    expect(await limits('AboveDailyCap')).toEqual([200n, 0n]);
  });

  test('when the token refuses, the reason is looked up', async () => {
    const id = await comment(db, repo, '/tip @tunde 5');
    ledger.refuse = () => 'TokenRefused';
    await submit(id);
    expect(await statesOf(db, id)).toEqual(['LowBalance']);
  });

  test('a closed Tab still goes to the contract, which is the one to refuse', async () => {
    await db.update(tabs).set({ closedAt: new Date() });
    const id = await comment(db, repo, '/tip @tunde 5');
    ledger.refuse = () => 'TabMissing';
    await submit(id);
    expect(await statesOf(db, id)).toEqual(['TabMissing']);
  });
});

describe('trouble on the way', () => {
  test('a dropped transaction is replaced only after its time limit', async () => {
    const id = await comment(db, repo, '/tip @tunde 5');
    ledger.onSend = () => 'drop';
    await expect(submit(id)).rejects.toThrow('did not go through');
    expect(await statesOf(db, id)).toEqual(['submitting']);
    ledger.onSend = () => 'accept';
    await submit(id);
    expect(await submissionsOf(db)).toEqual(['failed', 'succeeded']);
    expect(ledger.payments).toHaveLength(1);
  });

  test('a transaction that fails on the ledger is tried again, and the refusal explained', async () => {
    const id = await comment(db, repo, '/tip @tunde 5');
    ledger.failNext = true;
    await expect(submit(id)).rejects.toThrow('did not go through');
    ledger.refuse = () => 'AbovePerTipCap';
    await submit(id);
    expect(await statesOf(db, id)).toEqual(['AbovePerTipCap']);
    expect(ledger.payments).toEqual([]);
  });

  test('an answer lost after sending is not taken for a failure', async () => {
    const id = await comment(db, repo, '/tip @tunde 5');
    const timeout: Chain = {
      ...chain,
      send: async (envelope) => {
        await chain.send(envelope);
        throw new Error('Timed out');
      },
    };
    await expect(submit(id, timeout)).rejects.toThrow('Timed out');
    expect(await statesOf(db, id)).toEqual(['submitting']);
    // Even the last attempt must not call it failed while the transaction may have landed.
    await giveUpOnTips({ db, chain }, id);
    expect(await statesOf(db, id)).toEqual(['submitting']);
    await submit(id);
    expect(await statesOf(db, id)).toEqual(['paid']);
    expect(ledger.payments).toHaveLength(1);
  });

  test('if Stellar never answers, nothing was sent and the tip fails', async () => {
    const id = await comment(db, repo, '/tip @tunde 5');
    const down: Chain = { ...chain, prepare: () => Promise.reject(new Error('Unreachable')) };
    await expect(submit(id, down)).rejects.toThrow('Unreachable');
    await giveUpOnTips({ db, chain }, id);
    expect(await statesOf(db, id)).toEqual(['StellarUnavailable']);
  });

  test('a tip already on the ledger is recorded, not sent again', async () => {
    const id = await comment(db, repo, '/tip @tunde 5');
    await submit(id);
    // As if the database had been restored from a backup.
    await db.update(tips).set({ state: 'submitting', submissionId: null });
    await db.delete(submissions);
    await submit(id);
    expect(await statesOf(db, id)).toEqual(['paid']);
    expect(ledger.payments).toHaveLength(1);
  });

  test("a result older than the RPC's memory is found through the tip itself", async () => {
    const id = await comment(db, repo, '/tip @tunde 5');
    const crash: Chain = { ...chain, getTransaction: () => Promise.reject(new Error('Killed')) };
    await expect(submit(id, crash)).rejects.toThrow('Killed');
    await chain.send((await db.select().from(submissions))[0]!.envelope);
    ledger.results.clear();
    ledger.now += 8 * 86_400_000;
    await resumeSubmissions({ db, chain });
    expect(await statesOf(db, id)).toEqual(['paid']);
    expect(ledger.payments).toHaveLength(1);
  });
});

/** Stopping at each step of "Sending exactly once". crash.ts does it on testnet. */
describe('killed and restarted', () => {
  const killed = () => Promise.reject(new Error('Killed'));
  const afterwards =
    <A extends unknown[], R>(call: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      await call(...args);
      return killed();
    };
  const stops: [string, (chain: Chain) => Partial<Chain>, number][] = [
    ['1, with the lock taken', () => ({ prepare: killed }), 0],
    ['2, signed but not saved', (chain) => ({ prepare: afterwards(chain.prepare) }), 0],
    ['3, saved but not sent', () => ({ getTransaction: killed }), 0],
    ['4, sent without an answer', (chain) => ({ send: afterwards(chain.send) }), 1],
    ['4, confirmed but not recorded', () => ({ getTips: killed }), 1],
  ];
  test.each(stops)('after step %s, exactly one payment', async (_name, stop, before) => {
    const id = await comment(db, repo, '/tip team 10');
    await expect(submit(id, { ...chain, ...stop(chain) })).rejects.toThrow('Killed');
    expect(ledger.payments).toHaveLength(before * 3);
    await resumeSubmissions({ db, chain });
    await submit(id);
    expect(await statesOf(db, id)).toEqual(['paid', 'held', 'held']);
    expect(ledger.payments).toHaveLength(3);
    expect(new Set(ledger.payments).size).toBe(3);
  });
});
