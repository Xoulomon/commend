import { openChains } from '@commend/core/chain';
import { loadConfig } from '@commend/core/config';
import { connect } from '@commend/core/db';
import type { GitHub } from '@commend/core/github';
import { beat, HEARTBEAT_MS } from '@commend/core/health';
import { appGitHub } from '@commend/core/octokit';
import { readDemo } from '@commend/core/demo';
import type { Env } from '@commend/core/networks';
import { fakeGitHub } from '@commend/fixtures/github';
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

function realGitHub(): GitHub {
  if (config.github) return appGitHub(config.github);
  console.warn('GitHub is off: the GITHUB_ variables are not set');
  const off = () => Promise.reject(new Error('The GitHub App is not configured'));
  return {
    ...{ getPerson: off, getThread: off, react: off },
    ...{ findComment: off, createComment: off, updateComment: off },
  };
}

async function work(): Promise<void> {
  const { signal } = stop;
  const { appUrl } = config;
  if (!config.demo) {
    const { networks } = config;
    const chains = openChains(networks, env);
    if (chains.length === 0) console.warn('No network has a contract ID and an operator secret');
    return runWorker({ db, chains, github: realGitHub(), networks, appUrl, signal });
  }
  const networks = await setUpDemo(env, signal).catch((error) => {
    if (!signal.aborted) throw error;
  });
  if (!networks) return;
  const chains = openChains(networks, readDemo(env)!.env);
  await Promise.all([
    runWorker({ db, chains, github: fakeGitHub(), networks, appUrl, signal }),
    sendSampleTips(db, chains[0]!, networks, env, signal),
  ]);
}

console.log('Worker started');
await Promise.all([heartbeat(), work()]);
await db.$client.end();
console.log('Worker stopped');
