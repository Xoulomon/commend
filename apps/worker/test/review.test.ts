/** What the review of 29 December 2026 found, by its number there. */
import { Refused, type Chain, type ChainEvent } from '@commend/core/chain';
import { receiveComment, verifyCommand } from '@commend/core/commands';
import type { Db } from '@commend/core/db';
import { commands, tabs, tips, walletLinks } from '@commend/core/schema';
import { people, samplePullRequest } from '@commend/fixtures/github';
import { ne } from 'drizzle-orm';
import { expect, onTestFinished, test } from 'vitest';
import { createTestDb } from '../../../packages/core/test/postgres.ts';
import { indexEvents } from '../indexer.ts';
import { submitTips } from '../submitter.ts';
import { comment, FakeLedger, github, networks, seed, statesOf } from './setup.ts';

async function open() {
  const db = await createTestDb();
  onTestFinished(() => db.$client.end());
  return { db, repo: await seed(db) };
}

/** Mina's own Tab works. The other one, which holds more, is refused as the contract would. */
async function tipBeside(db: Db, repo: Awaited<ReturnType<typeof seed>>, code: string) {
  await db.insert(tabs).values({
    ...{ network: 'testnet', githubId: people.mina.id, ownerAddress: 'other-wallet' },
    ...{ currency: 'XLM', remaining: 10n ** 15n, liveUntilLedger: 10 },
  });
  const base = new FakeLedger().chain();
  let payer = '';
  const chain: Chain = {
    ...base,
    tipFromTab: (...given) => {
      payer = given[0];
      return base.tipFromTab(...given);
    },
    prepare: async (operation) => {
      if (payer === 'other-wallet') throw new Refused(code);
      return base.prepare(operation);
    },
  };
  const id = await comment(db, repo, '/tip @tunde 5 XLM');
  await submitTips({ db, chain }, id);
  return statesOf(db, id);
}

test("2a. a stranger's empty Tab in Mina's name doesn't stop her tips", async () => {
  const { db, repo } = await open();
  expect(await tipBeside(db, repo, 'TokenRefused')).toEqual(['held']);
});

test("2b. Mina's expired Tab on an old wallet doesn't stop her tips", async () => {
  const { db, repo } = await open();
  expect(await tipBeside(db, repo, 'TabExpired')).toEqual(['held']);
});

test("2c. a limit on Mina's own Tab still stops a tip, whatever other Tabs there are", async () => {
  const { db, repo } = await open();
  await db.insert(walletLinks).values({
    ...{ network: 'testnet', githubId: people.mina.id, address: 'other-wallet' },
  });
  expect(await tipBeside(db, repo, 'AbovePerTipCap')).toEqual(['AbovePerTipCap']);
});

test('4. a Tab opened for an impossible GitHub ID does not stop the indexer', async () => {
  const { db } = await open();
  const token = networks.testnet.currencies[0]!.token;
  const event: ChainEvent = {
    ...{ id: '1', ledger: 1, txHash: 'x', type: 'tab_set', topics: ['stranger', token] },
    fields: { github_id: `${2n ** 64n - 1n}` },
  };
  const chain: Chain = {
    ...new FakeLedger().chain(),
    getEvents: async () => ({ events: [event], cursor: '1', more: false }),
    getTab: async () => ({
      // As `getTab` in chain.ts reads a u64.
      ...{ githubId: Number(2n ** 64n - 1n), remaining: 1n, perTipCap: null, dailyCap: null },
      ...{ spentToday: 0n, liveUntilLedger: 10 ** 6 },
    }),
  };
  await expect(indexEvents({ db, chain })).resolves.toBeUndefined();
});

test('9. five tips a day to one person hold when commands are verified side by side', async () => {
  const { db, repo } = await open();
  for (let id = 9001; id <= 9010; id++) {
    await receiveComment(db, networks, repo, {
      ...{ id, body: '/tip @tunde 1 XLM', author: people.mina, threadNumber: samplePullRequest },
      writtenAt: new Date(),
    });
  }
  const all = await db.select().from(commands);
  // The worker has two loops. In pairs, as they would take them.
  for (let from = 0; from < all.length; from += 2) {
    await Promise.all(all.slice(from, from + 2).map(({ id }) => verifyCommand(db, github, id)));
  }
  expect(await db.$count(tips, ne(tips.state, 'rejected'))).toBeLessThanOrEqual(5);
});
