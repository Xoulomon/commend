import { rpc } from '@stellar/stellar-sdk';
import { sql } from 'drizzle-orm';
import type { Db } from './db.ts';
import type { Network, Networks } from './networks.ts';
import { workerHeartbeats } from './schema.ts';

export const HEARTBEAT_MS = 10_000;
const STALE_SECONDS = 30;
const TIMEOUT_MS = 5_000;

export type Check =
  { status: 'ok'; detail?: string } | { status: 'red'; detail: string } | { status: 'off' };

export interface Health {
  ok: boolean;
  checks: Record<'database' | 'worker' | 'testnet' | 'mainnet', Check>;
}

export async function beat(db: Db): Promise<void> {
  // The database's clock is used throughout, so a skewed container can't look alive or dead.
  await db
    .insert(workerHeartbeats)
    .values({ worker: 'main', at: sql`now()` })
    .onConflictDoUpdate({ target: workerHeartbeats.worker, set: { at: sql`now()` } });
}

export async function checkHealth(db: Db, networks: Networks): Promise<Health> {
  const [database, worker, testnet, mainnet] = await Promise.all([
    run('Database is unreachable', async () => {
      await db.execute(sql`select 1`);
    }),
    run('Heartbeat could not be read', () => checkWorker(db)),
    run('RPC is unreachable', () => checkRpc(networks.testnet)),
    networks.mainnet
      ? run('RPC is unreachable', () => checkRpc(networks.mainnet!))
      : ({ status: 'off' } as const),
  ]);
  const checks = { database, worker, testnet, mainnet };
  return { ok: Object.values(checks).every((check) => check.status !== 'red'), checks };
}

/** This page is public, so a failure shows our wording and never the error, which may hold a URL. */
async function run(failure: string, check: () => Promise<Check | void>): Promise<Check> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<Check>((resolve) => {
    timer = setTimeout(() => resolve({ status: 'red', detail: 'Timed out' }), TIMEOUT_MS);
  });
  try {
    return (await Promise.race([check(), timeout])) ?? { status: 'ok' };
  } catch {
    return { status: 'red', detail: failure };
  } finally {
    clearTimeout(timer);
  }
}

async function checkWorker(db: Db): Promise<Check> {
  const [row] = await db
    .select({
      age: sql<number>`extract(epoch from now() - ${workerHeartbeats.at})::int`,
    })
    .from(workerHeartbeats);
  if (!row) return { status: 'red', detail: 'No heartbeat yet' };
  const detail = `Last heartbeat ${row.age} seconds ago`;
  return row.age > STALE_SECONDS ? { status: 'red', detail } : { status: 'ok', detail };
}

async function checkRpc(network: Network): Promise<Check> {
  const server = new rpc.Server(network.rpcUrl, {
    allowHttp: network.rpcUrl.startsWith('http://'),
  });
  const [{ status }, { passphrase }] = await Promise.all([server.getHealth(), server.getNetwork()]);
  if (passphrase !== network.passphrase) {
    return { status: 'red', detail: 'RPC belongs to a different network' };
  }
  return status === 'healthy' ? { status: 'ok' } : { status: 'red', detail: 'RPC is not healthy' };
}
