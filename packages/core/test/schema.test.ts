import { afterAll, beforeAll, expect, test } from 'vitest';
import type { Db } from '../db.ts';
import { commands, repos, submissions, tips, users } from '../schema.ts';
import { createTestDb } from './postgres.ts';

let db: Db;
let commandId: string;
let userId: string;

/** The name of the constraint that refused a write. */
const refusal = (write: Promise<unknown>) =>
  write.then(
    () => 'accepted',
    (error) => error.cause?.constraint_name as string,
  );

beforeAll(async () => {
  db = await createTestDb();
  const [user] = await db.insert(users).values({ githubId: 1, login: 'mina' }).returning();
  const [repo] = await db
    .insert(repos)
    .values({ githubRepoId: 1, owner: 'mina', name: 'court', isPrivate: false })
    .returning();
  expect(repo).toMatchObject({ network: 'testnet', defaultCurrency: 'XLM' });
  const [command] = await db
    .insert(commands)
    .values({
      network: 'testnet',
      source: 'qr',
      repoId: repo!.id,
      threadNumber: 1,
      currency: 'XLM',
      total: 1n,
    })
    .returning();
  userId = user!.id;
  commandId = command!.id;
});

afterAll(() => db.$client.end());

const tip = (values: Partial<typeof tips.$inferInsert>) =>
  db
    .insert(tips)
    .values({
      network: 'testnet',
      commandId,
      receiverGithubId: 2,
      amount: 1n,
      state: 'received',
      ...values,
    })
    .returning();

test('amounts keep every digit of an i128', async () => {
  const largest = 2n ** 127n - 1n;
  const [row] = await tip({ amount: largest });
  expect(row!.amount).toBe(largest);
});

test('a hidden tip cannot store its tipper', async () => {
  expect(await refusal(tip({ hidden: true, tipperUserId: userId }))).toBe(
    'hidden_tips_store_no_tipper',
  );
  expect(await refusal(tip({ hidden: true }))).toBe('accepted');
});

test('a tip must be positive', async () => {
  expect(await refusal(tip({ amount: 0n }))).toBe('tip_amount_is_positive');
});

test('an on-chain tip ID is unique within a network, not across them', async () => {
  await tip({ chainTipId: 'aa' });
  expect(await refusal(tip({ chainTipId: 'aa' }))).toMatch(/chainTipId/);
  expect(await refusal(tip({ chainTipId: 'aa', network: 'mainnet' }))).toBe('accepted');
});

test('a transaction can be recorded only once per network', async () => {
  const submission = {
    network: 'testnet',
    kind: 'tip',
    txHash: 'ff',
    envelope: 'AAAA',
    validUntil: new Date(),
  } as const;
  await db.insert(submissions).values(submission);
  expect(await refusal(db.insert(submissions).values(submission))).toMatch(/txHash/);
});
