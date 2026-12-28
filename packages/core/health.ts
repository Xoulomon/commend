import { rpc } from '@stellar/stellar-sdk';
import { sql } from 'drizzle-orm';
import type { Chain } from './chain.ts';
import type { Db } from './db.ts';
import type { Demo } from './demo.ts';
import { UNIT } from './money.ts';
import type { Network, Networks } from './networks.ts';
import { workerHeartbeats } from './schema.ts';

export const HEARTBEAT_MS = 10_000;
const STALE_SECONDS = 30;
const TIMEOUT_MS = 5_000;
/** A tip costs the operator about 0.07 XLM, and one for a team of ten about 0.7. */
const LOW_FUNDS = 5n * UNIT;

export type Check =
  { status: 'ok'; detail?: string } | { status: 'red'; detail: string } | { status: 'off' };

export interface Health {
  ok: boolean;
  checks: Record<'database' | 'worker' | 'testnet' | 'mainnet', Check> & { demo?: Check };
}

export async function beat(db: Db): Promise<void> {
  // The database's clock is used throughout, so a skewed container can't look alive or dead.
  await db
    .insert(workerHeartbeats)
    .values({ worker: 'main', at: sql`now()` })
    .onConflictDoUpdate({ target: workerHeartbeats.worker, set: { at: sql`now()` } });
}

/** `demo` is undefined outside demo mode, and null before its setup has begun. */
export async function checkHealth(
  db: Db,
  networks: Networks,
  chains: Chain[],
  demo?: Demo | null,
): Promise<Health> {
  const chainOn = (network: Network) => chains.find((chain) => chain.network.name === network.name);
  const [database, worker, testnet, mainnet] = await Promise.all([
    run('Database is unreachable', async () => {
      await db.execute(sql`select 1`);
    }),
    run('Heartbeat could not be read', () => checkWorker(db)),
    run('RPC is unreachable', () => checkNetwork(networks.testnet, chainOn(networks.testnet))),
    networks.mainnet
      ? run('RPC is unreachable', () => checkNetwork(networks.mainnet!, chainOn(networks.mainnet!)))
      : ({ status: 'off' } as const),
  ]);
  const checks: Health['checks'] = { database, worker, testnet, mainnet };
  if (demo !== undefined) checks.demo = checkDemo(demo);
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

function checkDemo(demo: Demo | null): Check {
  if (!demo) return { status: 'ok', detail: 'Setup is starting' };
  const { step, error, ready } = demo.setup;
  if (error)
    return { status: 'red', detail: `Setup is stuck, and trying again. ${step}: ${error}` };
  return { status: 'ok', detail: ready ? 'Ready' : `Setting up. ${step}` };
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

async function checkNetwork(network: Network, chain: Chain | undefined): Promise<Check> {
  const server = new rpc.Server(network.rpcUrl, {
    allowHttp: network.rpcUrl.startsWith('http://'),
  });
  const [{ status }, { passphrase }] = await Promise.all([server.getHealth(), server.getNetwork()]);
  if (passphrase !== network.passphrase) {
    return { status: 'red', detail: 'RPC belongs to a different network' };
  }
  if (status !== 'healthy') return { status: 'red', detail: 'RPC is not healthy' };
  // Without XLM for fees every tip would wait and then fail.
  if (chain && (await chain.getOperatorFunds()) < LOW_FUNDS) {
    return { status: 'red', detail: 'The operator account is almost out of XLM' };
  }
  return { status: 'ok' };
}
