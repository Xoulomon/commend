/** A whole new demo for the browser tests: its own Postgres, its own contract and accounts on
 * testnet, the worker and the website. Set WEB=dev to serve the source instead of the build. */
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { readDemo } from '@commend/core/demo';
import { loadNetworks } from '@commend/core/networks';
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import startPostgres from '../../../packages/core/test/postgres.ts';

const root = join(import.meta.dirname, '../../..');
const port = process.env.PORT || '3100';
const demoDir = process.env.DEMO_DIR || mkdtempSync(join(tmpdir(), 'commend-demo-'));
const origin = `http://localhost:${port}`;

const removePostgres = await startPostgres();
const children: ChildProcess[] = [];

function start(cwd: string, args: string[], env: Record<string, string> = {}) {
  const child = spawn(process.execPath, args, {
    ...{ cwd: join(root, cwd), stdio: 'inherit' },
    env: {
      ...{ PATH: process.env.PATH, HOME: process.env.HOME, DEMO: '1', DEMO_DIR: demoDir },
      ...{ APP_URL: origin, ORIGIN: origin, PORT: port },
      ...{ DATABASE_URL: `${process.env.TEST_POSTGRES}/template_commend`, ...env },
    },
  });
  // One without the other is no use, and a silent half would only make the tests wait.
  child.on('exit', () => stop());
  children.push(child);
}

let isStopping = false;
function stop() {
  if (isStopping) return;
  isStopping = true;
  const running = children.filter(
    ({ exitCode, signalCode }) => exitCode === null && signalCode === null,
  );
  for (const child of running) child.kill('SIGTERM');
  void Promise.all(running.map((child) => new Promise((done) => child.on('exit', done)))).then(
    () => {
      removePostgres();
      if (!process.env.DEMO_DIR) rmSync(demoDir, { recursive: true });
    },
  );
}
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, stop);

start('.', ['apps/worker/main.ts']);
if (process.env.WEB === 'dev') {
  start('apps/web', ['node_modules/vite/bin/vite.js', 'dev', '--port', port, '--strictPort']);
} else start('.', ['apps/web/build']);

/** A second website on the next port, for looking at only. Nothing here can reach mainnet: its
 * "mainnet" is the demo's contract on testnet. Its testnet is unreachable, to show what happens when
 * Stellar doesn't answer. It shares the database and sessions. */
// For the screenshots, which copy tips to the other network.
writeFileSync(join(demoDir, 'database-url'), `${process.env.TEST_POSTGRES}/template_commend`);
while (!isStopping && !readDemo({ DEMO_DIR: demoDir })?.setup.ready) await setTimeout(500);
if (!isStopping) {
  const { env } = readDemo({ DEMO_DIR: demoDir })!;
  const { rpcUrl, horizonUrl } = loadNetworks({}).testnet;
  const other = `http://localhost:${Number(port) + 1}`;
  start('.', ['apps/web/build'], {
    ...env,
    ...{ DEMO: '', APP_URL: other, ORIGIN: other, PORT: String(Number(port) + 1) },
    ...{ TESTNET_RPC_URL: 'http://127.0.0.1:9', MAINNET_RPC_URL: rpcUrl },
    // No key may serve two networks, so its unreachable testnet gets made-up ones.
    TESTNET_CONTRACT_ID: StrKey.encodeContract(randomBytes(32)),
    ...{ TESTNET_OPERATOR_SECRET: Keypair.random().secret() },
    ...{ TESTNET_DEPOSIT_SECRET: Keypair.random().secret() },
    ...{ MAINNET_HORIZON_URL: horizonUrl, MAINNET_CONTRACT_ID: env.TESTNET_CONTRACT_ID! },
    MAINNET_OPERATOR_SECRET: env.TESTNET_OPERATOR_SECRET!,
    MAINNET_DEPOSIT_SECRET: env.TESTNET_DEPOSIT_SECRET!,
  });
}
