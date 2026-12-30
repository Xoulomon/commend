/**
 * Builds the tipjar, deploys it, lists the currencies with the limits in PRD section 6, and reads
 * everything back from the ledger.
 *
 *   node scripts/deploy.ts                  to testnet
 *   node scripts/deploy.ts --short-expiry   a test build whose tips expire after 60 seconds
 *
 * Mainnet takes three steps, because the admin key never touches this machine:
 *
 *   node scripts/deploy.ts --mainnet --admin G…                  shows the cost and sends nothing
 *   node scripts/deploy.ts --mainnet --admin G… --send           deploys, and prints what the admin runs
 *   node scripts/deploy.ts --mainnet --admin G… --check C…       compares every setting with the PRD
 *
 * Needs the Stellar CLI and, in .stellar-keys, commend-admin and commend-operator for testnet or
 * commend-mainnet-operator and commend-mainnet-deposit. MAINNET_RPC_URL can replace the public RPC.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { uploadCost } from '../packages/core/chain.ts';
import { contractLimits, formatAmount } from '../packages/core/money.ts';
import {
  explorerUrl,
  loadNetworks,
  MAINNET,
  MAINNET_PUBLIC_RPC,
} from '../packages/core/networks.ts';

const root = join(import.meta.dirname, '..');
const keys = join(root, '.stellar-keys');
const { values: options } = parseArgs({
  options: {
    ...{ mainnet: { type: 'boolean' }, send: { type: 'boolean' }, check: { type: 'string' } },
    ...{ admin: { type: 'string' }, 'short-expiry': { type: 'boolean' } },
  },
});
const isMainnet = options.mainnet ?? false;
const shortExpiry = options['short-expiry'] ?? false;
if (isMainnet && shortExpiry) throw new Error('The short-expiry build is only for testnet');

const network = isMainnet
  ? { ...MAINNET, rpcUrl: process.env.MAINNET_RPC_URL || MAINNET_PUBLIC_RPC }
  : loadNetworks({}).testnet;
const connection = ['--rpc-url', network.rpcUrl, '--network-passphrase', network.passphrase];
/** The CLI offers 100 stroops, which mainnet left waiting on 30 December 2026. This is 0.01 XLM at most. */
const inclusionFee = isMainnet ? ['--inclusion-fee', '100000'] : [];
const local = ['--config-dir', keys, ...connection, ...inclusionFee];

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
  if (isMainnet && !code.equals(readFileSync(join(root, 'contracts/tipjar/tipjar.wasm')))) {
    throw new Error('This build is not the committed one, which is what was proven on testnet');
  }
  return { wasm, hash: createHash('sha256').update(code).digest('hex'), size: code.length };
}

/** Reads only, so any account may be the source. */
const read = (contract: string, source: string, ...call: string[]) =>
  JSON.parse(
    stellar(
      ...['contract', 'invoke', '--id', contract, '--source-account', source, '--send', 'no'],
      ...[...local, '--', ...call],
    ).output,
  );

function expect(what: string, actual: unknown, expected: unknown) {
  if (!isDeepStrictEqual(actual, expected)) {
    throw new Error(`${what} is ${JSON.stringify(actual)}, not ${JSON.stringify(expected)}`);
  }
  console.log(`  ${what}: ${JSON.stringify(actual)}`);
}

const setToken = ({ code, token }: { code: string; token: string }) => {
  const { minTip, maxTip, escrowCap } = contractLimits(network.name, code);
  return [
    ...['set_token', '--token', token, '--enabled', 'true', '--min_tip', `${minTip}`],
    ...['--max_tip', `${maxTip}`, '--escrow_cap', `${escrowCap}`],
  ];
};

function readBack(contract: string, admin: string, operator: string, hash: string) {
  console.log('Read back from the ledger:');
  const onChain = stellar('contract', 'info', 'hash', '--contract-id', contract, ...connection);
  expect('code', onChain.output, hash);
  expect('roles', read(contract, operator, 'get_config'), { admin, operator, paused: false });
  for (const { code, token } of network.currencies) {
    const { minTip, maxTip, escrowCap } = contractLimits(network.name, code);
    const listed = read(contract, operator, 'get_token', '--token', token);
    if (!listed) throw new Error(`${code} isn't listed yet`);
    const { escrowed, ...limits } = listed as Record<string, unknown>;
    expect(code, limits, {
      ...{ enabled: true, escrow_cap: `${escrowCap}` },
      ...{ max_tip: `${maxTip}`, min_tip: `${minTip}` },
    });
    console.log(`    held now: ${formatAmount(BigInt(escrowed as string))}`);
  }
  console.log(explorerUrl(network.name, 'contract', contract));
}

const address = (name: string) => stellar('keys', 'address', name, '--config-dir', keys).output;
const operatorKey = isMainnet ? 'commend-mainnet-operator' : 'commend-operator';
const operator = address(operatorKey);
const admin = isMainnet ? (options.admin ?? '') : address('commend-admin');
if (!/^G[A-Z2-7]{55}$/.test(admin)) throw new Error('--admin has to be a G… address');
if (isMainnet && [operator, address('commend-mainnet-deposit')].includes(admin)) {
  throw new Error('The admin has to be a key of its own, kept off this machine');
}

const { wasm, hash, size } = build();
console.log(`Built ${hash}, ${size} bytes${shortExpiry ? ', TEST BUILD' : ''}`);

if (options.check) {
  readBack(options.check, admin, operator, hash);
} else if (isMainnet && !options.send) {
  const cost = await uploadCost(network, operator, readFileSync(wasm));
  console.log(
    `Uploading the code would cost ${formatAmount(cost)} XLM, nearly all of it 120 days of rent`,
  );
  console.log(`Would deploy from ${operator}\nwith admin ${admin}. Nothing was sent.`);
} else {
  const deployed = stellar(
    ...['contract', 'deploy', '--wasm', wasm, '--source', operatorKey, ...local],
    ...['--', '--admin', admin, '--operator', operator],
  );
  const contract = deployed.output;
  console.log(`Deployed ${contract} in ${deployed.hash}`);
  console.log(`${network.name.toUpperCase()}_CONTRACT_ID=${contract}`);
  if (isMainnet) {
    console.log(
      '\nNow the admin runs these, each once the one before is in the ledger. Stellar Lab opens, where' +
        '\ntheir wallet signs and submits. The CLI then says it got no signature back, which is expected.',
    );
    for (const currency of network.currencies) {
      const quoted = [...connection, ...inclusionFee].map((part) =>
        part.includes(' ') ? `'${part}'` : part,
      );
      console.log(
        `\nstellar contract invoke --id ${contract} --source-account ${admin} ${quoted.join(' ')} --sign-with-lab \\\n` +
          `  -- ${setToken(currency).join(' ')}`,
      );
    }
  } else {
    for (const currency of network.currencies) {
      const { hash } = stellar(
        ...['contract', 'invoke', '--id', contract, '--source', 'commend-admin', ...local, '--'],
        ...setToken(currency),
      );
      console.log(`Listed ${currency.code} in ${hash}`);
    }
    readBack(contract, admin, operator, hash);
  }
}
