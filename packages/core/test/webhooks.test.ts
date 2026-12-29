import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, expect, test } from 'vitest';
import { fakeGitHub, people, samplePullRequest, sampleRepo } from '../../fixtures/github.ts';
import type { Db } from '../db.ts';
import { loadNetworks } from '../networks.ts';
import { commands, installations, jobs, repos, webhookDeliveries } from '../schema.ts';
import { isSigned, processWebhook, storeDelivery } from '../webhooks.ts';
import { createTestDb } from './postgres.ts';

let db: Db;
let github: ReturnType<typeof fakeGitHub>;
const opened: Db[] = [];
const networks = loadNetworks({});

beforeEach(async () => {
  db = await createTestDb();
  opened.push(db);
  github = fakeGitHub();
});
afterAll(() => Promise.all(opened.map((each) => each.$client.end())));

let next = 1;
async function deliver(event: string, payload: object) {
  const id = `delivery-${next++}`;
  await storeDelivery(db, id, event, payload);
  await processWebhook(db, github, networks, id);
  return id;
}

const account = { login: sampleRepo.owner };
const installation = { id: 7, account };
const hookRepo = (change = {}) => ({
  ...{ id: sampleRepo.githubRepoId, name: sampleRepo.name, private: false },
  full_name: `${sampleRepo.owner}/${sampleRepo.name}`,
  owner: account,
  ...change,
});
const comment = (body: string, change = {}, action = 'created') => ({
  ...{ action, issue: { number: samplePullRequest }, installation, repository: hookRepo() },
  comment: {
    ...{ id: 500, body, created_at: '2026-12-29T12:00:00Z' },
    user: { ...people.mina, type: 'User' },
    ...change,
  },
});
const repo = async () => (await db.select().from(repos))[0]!;

test("a signature is checked against GitHub's own example", () => {
  const secret = "It's a Secret to Everybody";
  const body = Buffer.from('Hello, World!');
  const signature = 'sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17';
  expect(isSigned(secret, body, signature)).toBe(true);
  expect(isSigned('another', body, signature)).toBe(false);
  expect(isSigned(secret, Buffer.from('Hello, World?'), signature)).toBe(false);
  expect(isSigned(secret, body, null)).toBe(false);
  expect(isSigned(secret, body, 'sha256=')).toBe(false);
});

test('an installation brings its repositories, on testnet with XLM', async () => {
  await deliver('installation', {
    ...{ action: 'created', installation },
    repositories: [hookRepo()],
  });
  expect(await repo()).toMatchObject({
    ...{ installationId: 7, owner: 'mina', name: 'centre-court', isPrivate: false },
    ...{ network: 'testnet', defaultCurrency: 'XLM' },
  });
  await deliver('installation', { action: 'suspend', installation });
  expect((await db.select().from(installations))[0]!.suspendedAt).toBeInstanceOf(Date);
  await deliver('installation', { action: 'unsuspend', installation });
  expect((await db.select().from(installations))[0]!.suspendedAt).toBeNull();
});

test('repositories can be added, removed and uninstalled, and keep their settings', async () => {
  const change = (added: object[], removed: object[]) =>
    deliver('installation_repositories', {
      ...{ installation, repositories_added: added, repositories_removed: removed },
    });
  await change([hookRepo(), hookRepo({ id: 8, name: 'other', full_name: 'mina/other' })], []);
  await db.update(repos).set({ defaultCurrency: 'USDC' });
  await change([], [{ id: 8 }]);
  const attached = async () =>
    (await db.select().from(repos)).filter((row) => row.installationId).map((row) => row.name);
  expect(await attached()).toEqual(['centre-court']);
  await deliver('installation', { action: 'deleted', installation });
  expect(await attached()).toEqual([]);
  expect(await db.$count(installations)).toBe(0);
  await change([hookRepo()], []);
  expect(await repo()).toBeDefined();
  expect(await db.select().from(repos).where(eq(repos.defaultCurrency, 'USDC'))).toHaveLength(2);
});

test('a private repository stays private when an older comment arrives late', async () => {
  await deliver('issue_comment', comment('Hello'));
  await deliver('repository', {
    ...{ action: 'privatized', installation },
    repository: hookRepo({ private: true, name: 'secret', full_name: 'mina/secret' }),
  });
  expect(await repo()).toMatchObject({ isPrivate: true, name: 'secret' });
  await deliver('issue_comment', comment('Written while it was public'));
  expect((await repo()).isPrivate).toBe(true);
  await deliver('repository', { action: 'publicized', installation, repository: hookRepo() });
  expect((await repo()).isPrivate).toBe(false);
});

test("a comment's own date decides whether it came before a switch of network", async () => {
  await deliver('issue_comment', comment('Hello'));
  await db.update(repos).set({ networkChangedAt: new Date('2026-12-29T13:00:00Z') });
  await deliver('issue_comment', comment('/tip @tunde 5 XLM'));
  expect((await db.select().from(commands))[0]).toMatchObject({ errorCode: 'NetworkChanged' });
});

test('a new command is recorded and gets 👀', async () => {
  await deliver('issue_comment', comment('/tip @tunde 5 XLM'));
  expect(await db.$count(commands)).toBe(1);
  expect(github.reactions).toEqual([{ commentId: 500, reaction: 'eyes' }]);
});

test("a person's comment counts even when our own App posted it for them", async () => {
  // This is how GitHub marks what the browser extension posts.
  const app = { id: 1, slug: 'commend', owner: account };
  await deliver('issue_comment', comment('/tip @tunde 5 XLM', { performed_via_github_app: app }));
  expect(await db.$count(commands)).toBe(1);
});

test('edits, deletions and bots are ignored, ours included', async () => {
  await deliver('issue_comment', comment('/tip @tunde 5 XLM', {}, 'edited'));
  await deliver('issue_comment', comment('/tip @tunde 5 XLM', {}, 'deleted'));
  const user = { id: 9, login: 'commend[bot]', type: 'Bot' };
  await deliver('issue_comment', comment('/tip @tunde 5 XLM', { user }));
  await deliver('issue_comment', comment('/tip @tunde 5 XLM', { user: null }));
  expect(await db.$count(commands)).toBe(0);
  expect(github.reactions).toEqual([]);
});

test('a processed delivery keeps no content, and doing it again does nothing', async () => {
  const id = await deliver('issue_comment', comment('/tip @tunde 5 XLM'));
  const [delivery] = await db.select().from(webhookDeliveries);
  expect(delivery).toMatchObject({ payload: {}, processedAt: expect.any(Date) });
  await db.delete(jobs);
  await storeDelivery(db, id, 'issue_comment', comment('/tip @tunde 5 XLM'));
  await processWebhook(db, github, networks, id);
  expect(await db.$count(jobs)).toBe(0);
  expect(await db.$count(commands)).toBe(1);
});

test('a delivery that failed is finished when GitHub sends it again', async () => {
  const react = github.react;
  github.react = () => Promise.reject(new Error('GitHub is down'));
  await expect(deliver('issue_comment', comment('/tip @tunde 5'))).rejects.toThrow('down');
  await db.delete(jobs).where(eq(jobs.kind, 'process_webhook'));
  github.react = react;
  const { deliveryId } = (await db.select().from(webhookDeliveries))[0]!;
  await storeDelivery(db, deliveryId, 'issue_comment', {});
  expect(await db.$count(jobs, eq(jobs.kind, 'process_webhook'))).toBe(1);
  await processWebhook(db, github, networks, deliveryId);
  expect(await db.$count(commands)).toBe(1);
  expect(github.reactions).toHaveLength(1);
});
