/**
 * Builds the tipjar, deploys it to testnet, lists the currencies with the limits in PRD section 6,
 * and reads everything back from the ledger.
 *
 *   node scripts/deploy.ts                  the real contract
 *   node scripts/deploy.ts --short-expiry   a test build whose tips expire after 60 seconds
 *
 * Needs the Stellar CLI and two identities in .stellar-keys: commend-admin and commend-operator.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { explorerUrl, loadNetworks } from '../packages/core/networks.ts';

const UNIT = 10_000_000n;
const MAX_TIP = 1_000n * UNIT;
const ESCROW_CAP = 100_000n * UNIT;
const MIN_TIP = { xlm: UNIT / 10n, stablecoin: UNIT / 100n };

const root = join(import.meta.dirname, '..');
const keys = join(root, '.stellar-keys');
const network = loadNetworks({}).testnet;
const connection = [
  ...['--config-dir', keys],
  ...['--rpc-url', network.rpcUrl, '--network-passphrase', network.passphrase],
];
const { values: options } = parseArgs({ options: { 'short-expiry': { type: 'boolean' } } });
const shortExpiry = options['short-expiry'] ?? false;

/** Returns what the command printed, and the hash of the last transaction it sent. */
function stellar(...args: string[]): { output: string; hash: string | undefined } {
  const run = spawnSync('stellar', args, { cwd: root, encoding: 'utf8' });
  if (run.error) throw run.error;
  if (run.status !== 0) throw new Error(`stellar ${args.slice(0, 2).join(' ')}:\n${run.stderr}`);
  return {
    output: run.stdout.trim(),
    hash: [...run.stderr.matchAll(/Signing transaction: ([0-9a-f]{64})/g)].at(-1)?.[1],
  };
}

function build(): { wasm: string; hash: string; size: number } {
  const folder = mkdtempSync(join(tmpdir(), 'tipjar-'));
  process.on('exit', () => rmSync(folder, { recursive: true }));
  stellar(
    ...['contract', 'build', '--locked', '--out-dir', folder],
    ...['--manifest-path', join(root, 'contracts/tipjar/Cargo.toml')],
    ...(shortExpiry ? ['--features', 'short-expiry'] : []),
  );
  const wasm = join(folder, 'tipjar.wasm');
  const marked = stellar('contract', 'info', 'meta', '--wasm', wasm).output.includes('test_build');
  if (marked !== shortExpiry) throw new Error('The build has the wrong tip expiry');
  const code = readFileSync(wasm);
  return { wasm, hash: createHash('sha256').update(code).digest('hex'), size: code.length };
}

function invoke(contract: string, ...call: string[]) {
  return stellar(
    ...['contract', 'invoke', '--id', contract, '--source', 'commend-admin', ...connection],
    ...['--', ...call],
  );
}

function expect(what: string, actual: unknown, expected: unknown) {
  if (!isDeepStrictEqual(actual, expected)) {
    throw new Error(`${what} is ${JSON.stringify(actual)}, not ${JSON.stringify(expected)}`);
  }
  console.log(`  ${what}: ${JSON.stringify(actual)}`);
}

const address = (name: string) => stellar('keys', 'address', name, '--config-dir', keys).output;
const admin = address('commend-admin');
const operator = address('commend-operator');

const { wasm, hash, size } = build();
console.log(`Built ${hash}, ${size} bytes${shortExpiry ? ', TEST BUILD' : ''}`);

const deployed = stellar(
  ...['contract', 'deploy', '--wasm', wasm, '--source', 'commend-admin', ...connection],
  ...['--', '--admin', admin, '--operator', operator],
);
const contract = deployed.output;
console.log(`Deployed ${contract} in ${deployed.hash}`);

const limits = network.currencies.map(({ code, issuer, token }) => ({
  code,
  token,
  min: issuer ? MIN_TIP.stablecoin : MIN_TIP.xlm,
}));
for (const { code, token, min } of limits) {
  const { hash } = invoke(
    ...([contract, 'set_token', '--token', token, '--enabled', 'true'] as const),
    ...['--min_tip', `${min}`, '--max_tip', `${MAX_TIP}`, '--escrow_cap', `${ESCROW_CAP}`],
  );
  console.log(`Listed ${code} in ${hash}`);
}

console.log('Read back from the ledger:');
const onChain = stellar('contract', 'info', 'hash', '--contract-id', contract, ...connection);
expect('code', onChain.output, hash);
expect('roles', JSON.parse(invoke(contract, 'get_config').output), {
  admin,
  operator,
  paused: false,
});
for (const { code, token, min } of limits) {
  expect(code, JSON.parse(invoke(contract, 'get_token', '--token', token).output), {
    enabled: true,
    escrow_cap: `${ESCROW_CAP}`,
    escrowed: '0',
    max_tip: `${MAX_TIP}`,
    min_tip: `${min}`,
  });
}
console.log(explorerUrl('testnet', 'contract', contract));
if (!shortExpiry) console.log(`TESTNET_CONTRACT_ID=${contract}`);
