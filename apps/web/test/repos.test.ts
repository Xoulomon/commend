import type { Db } from '@commend/core/db';
import { loadNetworks } from '@commend/core/networks';
import { installations, repos, users } from '@commend/core/schema';
import { people, sampleRepo } from '@commend/fixtures/github';
import { Keypair } from '@stellar/stellar-sdk';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { createTestDb } from '../../../packages/core/test/postgres.ts';

/** What GitHub would say about the repositories someone runs. */
let runs: number[] | null = [];
vi.mock('../src/lib/server/github-login.ts', () => ({ adminRepoIds: async () => runs }));

let db: Db;
let change: (body: object, isSignedIn?: boolean) => Promise<{ status: number; code?: string }>;

beforeAll(async () => {
  db = await createTestDb();
  // Any two contracts will do, but one can't serve both networks.
  const [contract, other] = loadNetworks({}).testnet.currencies.map(({ token }) => token);
  const secret = () => Keypair.random().secret();
  Object.assign(process.env, {
    ...{ APP_URL: 'http://localhost:3000', DEMO: '', TESTNET_CONTRACT_ID: contract },
    ...{ TESTNET_OPERATOR_SECRET: secret(), TESTNET_DEPOSIT_SECRET: secret() },
    // Settings only: this endpoint never talks to a network.
    ...{ MAINNET_RPC_URL: 'http://127.0.0.1:9', MAINNET_HORIZON_URL: 'http://127.0.0.1:9' },
    ...{ MAINNET_CONTRACT_ID: other, MAINNET_OPERATOR_SECRET: secret() },
    ...{ MAINNET_DEPOSIT_SECRET: secret() },
    DATABASE_URL: `${process.env.TEST_POSTGRES}/${db.$client.options.database}`,
  });
  const { installationId, owner } = sampleRepo;
  await db
    .insert(installations)
    .values({ githubInstallationId: installationId, accountLogin: owner });
  const [repo] = await db
    .insert(repos)
    .values({ ...sampleRepo, isPrivate: false })
    .returning();
  const { id: githubId, login } = people.mina;
  const [user] = await db.insert(users).values({ githubId, login }).returning();
  const { PATCH } = await import('../src/routes/api/repos/[id]/+server.ts');
  change = async (body, isSignedIn = true) => {
    const request = new Request('http://localhost/api/repos/x', {
      ...{ method: 'PATCH', body: JSON.stringify(body) },
      headers: { 'content-type': 'application/json' },
    });
    const event = { request, params: { id: repo!.id }, locals: { user: isSignedIn ? user : null } };
    const answer = await PATCH(event as unknown as Parameters<typeof PATCH>[0]);
    return { status: answer.status, ...(await answer.json()) };
  };
});
afterAll(async () => {
  const { app } = await import('../src/lib/server/app.ts');
  await Promise.all([db.$client.end(), app().db.$client.end()]);
});

const saved = async () => (await db.select().from(repos))[0]!.network;

test('only someone who runs the repository can change it', async () => {
  const body = { network: 'testnet', currency: 'USDC' };
  expect((await change(body, false)).status).toBe(401);
  runs = [];
  expect((await change(body)).status).toBe(404);
  runs = [sampleRepo.githubRepoId];
  expect((await change(body)).status).toBe(200);
  expect((await change({ ...body, currency: 'DOGE' })).status).toBe(400);
});

test('real money needs an explicit yes', async () => {
  runs = [sampleRepo.githubRepoId];
  const body = { network: 'mainnet', currency: 'USDC' };
  for (const realMoney of [undefined, false, 'true']) {
    expect(await change({ ...body, realMoney })).toMatchObject({
      status: 409,
      code: 'ConfirmMainnet',
    });
  }
  expect(await saved()).toBe('testnet');
  const changedAt = async () => (await db.select().from(repos))[0]!.networkChangedAt;
  // A new currency is no switch.
  expect(await changedAt()).toBeNull();
  expect((await change({ ...body, realMoney: true })).status).toBe(200);
  expect(await saved()).toBe('mainnet');
  const first = await changedAt();
  expect(first).toBeInstanceOf(Date);
  await change({ ...body, realMoney: true });
  expect(await changedAt()).toEqual(first);
});
