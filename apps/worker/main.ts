import { openChain, type Chain } from '@commend/core/chain';
import { loadConfig } from '@commend/core/config';
import { connect } from '@commend/core/db';
import type { GitHub } from '@commend/core/github';
import { beat, HEARTBEAT_MS } from '@commend/core/health';
import { appGitHub } from '@commend/core/octokit';
import { readDemo } from '@commend/core/demo';
import type { Env, Networks } from '@commend/core/networks';
import { fakeGitHub } from '@commend/fixtures/github';
import { Keypair } from '@stellar/stellar-sdk';
import { App } from 'octokit';
import { sendSampleTips, setUpDemo } from './demo.ts';
import { pause, runWorker } from './worker.ts';

const env: Env = process.env;
const config = loadConfig(env);
const db = connect(config.databaseUrl);
const stop = new AbortController();
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => stop.abort());

async function heartbeat(): Promise<void> {
  while (!stop.signal.aborted) {
    try {
      await beat(db);
    } catch (error) {
      // Postgres may be restarting. /healthz turns red by itself if this goes on.
      console.error('Heartbeat failed:', error instanceof Error ? error.message : error);
    }
    await pause(HEARTBEAT_MS, stop.signal);
  }
}

/** A network is on when it has a contract and an operator to sign for it. */
function openChains(networks: Networks, secrets: Env): Chain[] {
  return [networks.testnet, networks.mainnet].flatMap((network) => {
    if (!network) return [];
    const secret = secrets[`${network.name.toUpperCase()}_OPERATOR_SECRET`];
    if (!network.contractId || !secret) {
      console.warn(`${network.name} is off: it needs a contract ID and an operator secret`);
      return [];
    }
    return [openChain(network, network.contractId, Keypair.fromSecret(secret))];
  });
}

function realGitHub(): GitHub {
  const { GITHUB_APP_ID: appId, GITHUB_PRIVATE_KEY: privateKey } = env;
  if (appId && privateKey) {
    // Hosts often store the key on one line.
    return appGitHub(new App({ appId, privateKey: privateKey.replaceAll('\\n', '\n') }));
  }
  console.warn('GitHub is off: GITHUB_APP_ID and GITHUB_PRIVATE_KEY are not set');
  const off = () => Promise.reject(new Error('The GitHub App is not configured'));
  return { getPerson: off, getThread: off };
}

async function work(): Promise<void> {
  const { signal } = stop;
  if (!config.demo) {
    const chains = openChains(config.networks, env);
    return runWorker({ db, chains, github: realGitHub(), signal });
  }
  const networks = await setUpDemo(env, signal).catch((error) => {
    if (!signal.aborted) throw error;
  });
  if (!networks) return;
  const chains = openChains(networks, readDemo(env)!.env);
  await Promise.all([
    runWorker({ db, chains, github: fakeGitHub(), signal }),
    sendSampleTips(db, chains[0]!, networks, env, signal),
  ]);
}

console.log('Worker started');
await Promise.all([heartbeat(), work()]);
await db.$client.end();
console.log('Worker stopped');
