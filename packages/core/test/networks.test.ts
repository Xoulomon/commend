import { execFileSync } from 'node:child_process';
import { Asset, StrKey } from '@stellar/stellar-sdk';
import { describe, expect, test } from 'vitest';
import { loadConfig } from '../config.ts';
import { explorerUrl, loadNetworks, type Env } from '../networks.ts';

const MAINNET_ENV: Env = {
  MAINNET_RPC_URL: 'https://rpc.example',
  MAINNET_HORIZON_URL: 'https://horizon.example',
  MAINNET_CONTRACT_ID: StrKey.encodeContract(Buffer.alloc(32, 1)),
  MAINNET_OPERATOR_SECRET: 'not-a-real-operator-secret',
  MAINNET_DEPOSIT_SECRET: 'not-a-real-deposit-secret',
};

describe('networks', () => {
  test('mainnet stays off until every variable is set', () => {
    expect(loadNetworks({}).mainnet).toBeNull();
    for (const missing of Object.keys(MAINNET_ENV)) {
      expect(loadNetworks({ ...MAINNET_ENV, [missing]: '' }).mainnet, missing).toBeNull();
    }
    expect(loadNetworks(MAINNET_ENV).mainnet).toMatchObject({
      name: 'mainnet',
      rpcUrl: MAINNET_ENV.MAINNET_RPC_URL,
      contractId: MAINNET_ENV.MAINNET_CONTRACT_ID,
    });
  });

  test('no key or contract may serve twice, and the error names only the variables', () => {
    const twice = (one: string, other: string) =>
      expect(() => loadNetworks({ ...MAINNET_ENV, [one]: 'S-same', [other]: 'S-same' })).toThrow(
        `${one} and ${other} are the same. Each needs its own`,
      );
    twice('TESTNET_OPERATOR_SECRET', 'MAINNET_OPERATOR_SECRET');
    twice('TESTNET_DEPOSIT_SECRET', 'MAINNET_OPERATOR_SECRET');
    twice('MAINNET_OPERATOR_SECRET', 'MAINNET_DEPOSIT_SECRET');
    const { MAINNET_CONTRACT_ID } = MAINNET_ENV;
    expect(() =>
      loadNetworks({ ...MAINNET_ENV, TESTNET_CONTRACT_ID: MAINNET_CONTRACT_ID }),
    ).toThrow('TESTNET_CONTRACT_ID and MAINNET_CONTRACT_ID are the same');
  });

  test('secrets never reach the network objects', () => {
    const loaded = JSON.stringify(loadNetworks(MAINNET_ENV));
    expect(loaded).not.toContain(MAINNET_ENV.MAINNET_OPERATOR_SECRET);
    expect(loaded).not.toContain(MAINNET_ENV.MAINNET_DEPOSIT_SECRET);
  });

  test('every token contract is the one its asset derives to', () => {
    const { testnet, mainnet } = loadNetworks(MAINNET_ENV);
    for (const network of [testnet, mainnet!]) {
      for (const { code, issuer, token } of network.currencies) {
        const asset = issuer ? new Asset(code, issuer) : Asset.native();
        expect(asset.contractId(network.passphrase), `${network.name} ${code}`).toBe(token);
      }
    }
  });

  test('a malformed contract ID is refused', () => {
    expect(() => loadNetworks({ TESTNET_CONTRACT_ID: 'CABC' })).toThrow('TESTNET_CONTRACT_ID');
  });

  test('explorer links name the right network', () => {
    expect(explorerUrl('mainnet', 'tx', 'ab')).toMatch(/\/public\/tx\/ab$/);
    expect(explorerUrl('testnet', 'contract', 'C1')).toMatch(/\/testnet\/contract\/C1$/);
  });

  test('no other source file holds a passphrase, issuer, contract ID or explorer link', () => {
    const pattern = String.raw`Test SDF Networ[k]|Public Global Stellar Networ[k]|\b[GC][A-Z2-7]{55}\b|stellar\.exper[t]/`;
    const files = execFileSync(
      'git',
      // Documents quote these values on purpose.
      ['grep', '--untracked', '-lP', pattern, '--', ':/', ':!*.md', ':!requirements.json'],
      { encoding: 'utf8' },
    );
    expect(files.trim().split('\n')).toEqual(['packages/core/networks.ts']);
  });
});

describe('config', () => {
  const base = { APP_URL: 'http://localhost:3000', DATABASE_URL: 'postgres://localhost/x' };

  test('demo mode refuses to start beside any mainnet variable, without printing its value', () => {
    const env = { ...base, DEMO: '1', MAINNET_OPERATOR_SECRET: 'hunter2' };
    expect(() => loadConfig(env)).toThrow("DEMO=1 can't run with MAINNET_OPERATOR_SECRET set");
    expect(loadConfig({ ...base, DEMO: '1', MAINNET_RPC_URL: '' }).demo).toBe(true);
  });

  test('a database and an address are required', () => {
    expect(() => loadConfig({})).toThrow('DATABASE_URL is not set');
    expect(() => loadConfig({ DATABASE_URL: 'postgres://x' })).toThrow('APP_URL is not set');
  });
});
