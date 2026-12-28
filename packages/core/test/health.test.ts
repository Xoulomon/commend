import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import type { Chain } from '../chain.ts';
import type { Db } from '../db.ts';
import { connect } from '../db.ts';
import { beat, checkHealth } from '../health.ts';
import { UNIT } from '../money.ts';
import { loadNetworks, type Networks } from '../networks.ts';
import { workerHeartbeats } from '../schema.ts';
import { createTestDb } from './postgres.ts';

let db: Db;
let rpc: Server;
let networks: Networks;
let passphrase: string;

beforeAll(async () => {
  db = await createTestDb();
  rpc = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      const { id, method } = JSON.parse(body);
      const result = method === 'getNetwork' ? { passphrase } : { status: 'healthy' };
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ jsonrpc: '2.0', id, result }));
    });
  });
  await new Promise<void>((resolve) => rpc.listen(0, '127.0.0.1', resolve));
  const { port } = rpc.address() as AddressInfo;
  networks = loadNetworks({ TESTNET_RPC_URL: `http://127.0.0.1:${port}` });
});

beforeEach(async () => {
  passphrase = networks.testnet.passphrase;
  await db.delete(workerHeartbeats);
});

afterAll(async () => {
  await db.$client.end();
  rpc.close();
});

test('everything is well after a heartbeat, and mainnet being off is not a fault', async () => {
  await beat(db);
  await beat(db);
  const health = await checkHealth(db, networks, []);
  expect(health).toMatchObject({
    ok: true,
    checks: { database: { status: 'ok' }, worker: { status: 'ok' }, testnet: { status: 'ok' } },
  });
  expect(health.checks.mainnet).toEqual({ status: 'off' });
});

test('the worker is red before its first heartbeat and once the last is too old', async () => {
  expect((await checkHealth(db, networks, [])).checks.worker.status).toBe('red');
  await beat(db);
  await db.update(workerHeartbeats).set({ at: sql`now() - interval '31 seconds'` });
  const health = await checkHealth(db, networks, []);
  expect(health.ok).toBe(false);
  expect(health.checks.worker).toEqual({ status: 'red', detail: 'Last heartbeat 31 seconds ago' });
});

test('an RPC for another network is red', async () => {
  passphrase = 'Some other network';
  expect((await checkHealth(db, networks, [])).checks.testnet).toEqual({
    status: 'red',
    detail: 'RPC belongs to a different network',
  });
});

test('an operator that is running out of XLM is red before tips start to fail', async () => {
  await beat(db);
  const check = async (funds: bigint) => {
    const chain = { network: networks.testnet, getOperatorFunds: async () => funds };
    return (await checkHealth(db, networks, [chain as unknown as Chain])).checks.testnet;
  };
  expect(await check(5n * UNIT)).toEqual({ status: 'ok' });
  expect(await check(5n * UNIT - 1n)).toEqual({
    status: 'red',
    detail: 'The operator account is almost out of XLM',
  });
});

test('failures never show the address, which may hold a key', async () => {
  const lost = connect('postgres://user:hunter2@127.0.0.1:1/x');
  const lostNetworks = loadNetworks({ TESTNET_RPC_URL: 'http://127.0.0.1:1/hunter2' });
  const health = await checkHealth(lost, lostNetworks, []);
  expect(health.checks.database.status).toBe('red');
  expect(health.checks.testnet.status).toBe('red');
  expect(JSON.stringify(health)).not.toContain('hunter2');
  await lost.$client.end();
});

test('in demo mode, a setup that is stuck says where', async () => {
  await beat(db);
  const setup = { step: 'Deploying the contract', error: null, ready: false };
  const check = async (change: object) =>
    checkHealth(db, networks, [], { env: {}, accounts: {}, setup: { ...setup, ...change } });
  expect((await check({})).checks.demo).toEqual({
    status: 'ok',
    detail: 'Setting up. Deploying the contract',
  });
  const stuck = await check({ error: 'The faucet is busy' });
  expect(stuck.ok).toBe(false);
  expect(stuck.checks.demo).toMatchObject({
    detail: expect.stringContaining('The faucet is busy'),
  });
});
