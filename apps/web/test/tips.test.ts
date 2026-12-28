import type { Db } from '@commend/core/db';
import { loadNetworks } from '@commend/core/networks';
import { fakeGitHub } from '@commend/fixtures/github';
import { Keypair } from '@stellar/stellar-sdk';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createTestDb } from '../../../packages/core/test/postgres.ts';

let db: Db;
let ask: (address: string, user?: object | null) => Promise<string>;

beforeAll(async () => {
  db = await createTestDb();
  Object.assign(process.env, {
    ...{ APP_URL: 'http://localhost:3000', DEMO: '' },
    TESTNET_CONTRACT_ID: loadNetworks({}).testnet.currencies[0]!.token,
    TESTNET_OPERATOR_SECRET: Keypair.random().secret(),
    DATABASE_URL: `${process.env.TEST_POSTGRES}/${db.$client.options.database}`,
  });
  const { app } = await import('../src/lib/server/app.ts');
  Object.assign(app(), { github: fakeGitHub() });
  const { POST } = await import('../src/routes/api/[network=network]/tips/+server.ts');
  ask = async (address, user = null) => {
    // No such thread, so a request that gets through ends there.
    const request = new Request('http://localhost', { method: 'POST', body: '{"thread":"x"}' });
    const event = {
      ...{ request, params: { network: 'testnet' }, locals: { user } },
      getClientAddress: () => address,
    };
    const answer = await POST(event as unknown as Parameters<typeof POST>[0]);
    return (await answer.json()).code;
  };
});
afterAll(async () => {
  const { app } = await import('../src/lib/server/app.ts');
  await Promise.all([db.$client.end(), app().db.$client.end()]);
});

test('a guest gets ten requests an hour, and only that address is slowed down', async () => {
  for (let index = 0; index < 10; index++) expect(await ask('192.0.2.1')).toBe('NoSuchThread');
  expect(await ask('192.0.2.1')).toBe('TooManyRequests');
  expect(await ask('192.0.2.2')).toBe('NoSuchThread');
  expect(await ask('192.0.2.1', { githubId: 1 })).toBe('NoSuchThread');
});
