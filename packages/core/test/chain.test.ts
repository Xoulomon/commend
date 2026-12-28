import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Address, Contract, Keypair, SorobanDataBuilder, xdr } from '@stellar/stellar-sdk';
import { expect, onTestFinished, test } from 'vitest';
import { openChain, refusal, Refused } from '../chain.ts';
import { contractLimits, UNIT } from '../money.ts';
import { loadNetworks } from '../networks.ts';
import recorded from './refusals.json' with { type: 'json' };

const read = ({ error, events }: { error: string; events: string[] }) => ({
  error,
  events: events.map((event) => xdr.DiagnosticEvent.fromXdr(event, 'base64')),
});
/** In both recordings the last event comes from the tipjar. */
const tipjarIn = ({ events }: ReturnType<typeof read>) =>
  Address.contract(events.at(-1)!.event.contractId!.toBytes()).toString();

// Both simulations failed on testnet with the same words: "HostError: Error(Contract, #9)".
test('error 9 from the tipjar is the per-tip cap', () => {
  const simulation = read(recorded.byTipjar);
  expect(refusal(simulation, tipjarIn(simulation))).toMatchObject({ code: 'AbovePerTipCap' });
});

test('error 9 from the token is not', () => {
  const simulation = read(recorded.byToken);
  expect(simulation.error).toBe(recorded.byTipjar.error);
  expect(refusal(simulation, tipjarIn(simulation))).toMatchObject({ code: 'TokenRefused' });
});

test('any other failure may pass, so it is not a refusal', () => {
  const error = refusal({ error: 'HostError: Error(Budget, ExceededLimit)\n…', events: [] }, 'C');
  expect(error).not.toBeInstanceOf(Refused);
  expect(error.message).toContain('ExceededLimit');
});

test('the contract that the demo deploys is the one docs/PROOF.md describes', () => {
  const root = new URL('../../../', import.meta.url);
  const wasm = readFileSync(new URL('contracts/tipjar/tipjar.wasm', root));
  const hash = createHash('sha256').update(wasm).digest('hex');
  expect(readFileSync(new URL('docs/PROOF.md', root), 'utf8')).toContain(hash);
});

/** An RPC server that knows one contract, its code and the operator's account, and names any fee. */
async function rpcWith(state: { fee: bigint; codeLeft: number; sponsoring?: number }) {
  const operator = Keypair.random();
  const contractId = loadNetworks({}).testnet.currencies[0]!.token;
  const LATEST = 1_000_000;
  const hash = new xdr.Hash(Buffer.alloc(32, 9));
  const instanceKey = new Contract(contractId).getFootprint();
  const codeKey = xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash }));
  const accountKey = xdr.LedgerKey.account(
    new xdr.LedgerKeyAccount({ accountId: operator.xdrPublicKey() }),
  );
  const instance = xdr.LedgerEntryData.contractData(
    new xdr.ContractDataEntry({
      ext: xdr.ExtensionPoint.v0(),
      contract: new Address(contractId).toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent,
      val: xdr.ScVal.scvContractInstance(
        new xdr.ScContractInstance({
          executable: xdr.ContractExecutable.contractExecutableWasm(hash),
          storage: null,
        }),
      ),
    }),
  );
  const code = xdr.LedgerEntryData.contractCode(
    new xdr.ContractCodeEntry({
      ext: xdr.ContractCodeEntryExt.v0(),
      hash,
      code: Buffer.alloc(4),
    }),
  );
  const account = xdr.LedgerEntryData.account(
    new xdr.AccountEntry({
      accountId: operator.xdrPublicKey(),
      balance: 10n * UNIT,
      seqNum: 1n,
      numSubEntries: 0,
      inflationDest: null,
      flags: 0,
      homeDomain: '',
      thresholds: Buffer.from([1, 0, 0, 0]),
      signers: [],
      ext: xdr.AccountEntryExt.v1(
        new xdr.AccountEntryExtensionV1({
          liabilities: new xdr.Liabilities({ buying: 0n, selling: 0n }),
          ext: xdr.AccountEntryExtensionV1Ext.v2(
            new xdr.AccountEntryExtensionV2({
              numSponsored: 0,
              numSponsoring: state.sponsoring ?? 0,
              signerSponsoringIDs: [],
              ext: xdr.AccountEntryExtensionV2Ext.v0(),
            }),
          ),
        }),
      ),
    }),
  );
  const known = [
    { key: instanceKey, data: instance, left: 4_000_000 },
    { key: codeKey, data: code, left: state.codeLeft },
    { key: accountKey, data: account, left: undefined },
  ];
  const answer = (method: string, params: { keys?: string[] }) => {
    if (method === 'getTransaction') {
      const [oldestLedger, oldestLedgerCloseTime] = [1, '1793000005'];
      const latest = { latestLedger: LATEST, latestLedgerCloseTime: '1798000000' };
      return { status: 'NOT_FOUND', ...latest, oldestLedger, oldestLedgerCloseTime };
    }
    if (method === 'getLedgerEntries') {
      const entries = known.flatMap(({ key, data, left }) =>
        params.keys!.includes(key.toXdr('base64'))
          ? [
              {
                ...{ key: key.toXdr('base64'), xdr: data.toXdr('base64') },
                ...{ lastModifiedLedgerSeq: 1, liveUntilLedgerSeq: left && LATEST + left },
              },
            ]
          : [],
      );
      return { entries, latestLedger: LATEST };
    }
    return {
      ...{ latestLedger: LATEST, minResourceFee: `${state.fee}`, events: [] },
      transactionData: new SorobanDataBuilder().build().toXdr('base64'),
      results: [{ auth: [], xdr: xdr.ScVal.scvVoid().toXdr('base64') }],
    };
  };
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      const { id, method, params } = JSON.parse(body);
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ jsonrpc: '2.0', id, result: answer(method, params) }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  onTestFinished(() => void server.close());
  const { port } = server.address() as AddressInfo;
  const { testnet } = loadNetworks({ TESTNET_RPC_URL: `http://127.0.0.1:${port}` });
  const chain = openChain(testnet, contractId, operator);
  return { chain };
}
const DAY = 17_280;

test("the worker renews the contract's code before any caller could be billed for it", async () => {
  const early = await rpcWith({ fee: 24n * UNIT, codeLeft: 46 * DAY });
  expect(await early.chain.prepareExtension([], [])).toBeNull();
  // The contract itself starts charging callers at 30 days, and this job runs weekly.
  const due = await rpcWith({ fee: 24n * UNIT, codeLeft: 44 * DAY });
  expect(await due.chain.prepareExtension([], [])).toMatchObject({
    txHash: expect.stringMatching(/^[0-9a-f]{64}$/),
  });
});

test('nobody is asked to sign a call with an absurd fee', async () => {
  const claim = (fee: bigint) =>
    rpcWith({ fee, codeLeft: 100 * DAY }).then(({ chain }) => chain.prepare(chain.claim([])));
  await expect(claim(5n * UNIT)).resolves.toHaveProperty('envelope');
  await expect(claim(24n * UNIT)).rejects.toThrow('The fee would be 24 XLM');
});

test("reserves lent to new wallets don't count as the operator's money", async () => {
  const { chain } = await rpcWith({ fee: 1n, codeLeft: 100 * DAY, sponsoring: 6 });
  // Of 10 XLM, 1 is its own reserve and 3 are lent.
  expect(await chain.getOperatorFunds()).toBe(6n * UNIT);
});

test('the limits are those in PRD section 6', () => {
  const inWhole = (network: 'testnet' | 'mainnet', code: string) => {
    const { minTip, maxTip, escrowCap } = contractLimits(network, code);
    return [Number(minTip) / 1e7, maxTip / UNIT, escrowCap / UNIT];
  };
  expect(inWhole('mainnet', 'XLM')).toEqual([0.1, 100n, 1_000n]);
  for (const code of ['USDC', 'EURC', 'USDT0']) {
    expect(inWhole('mainnet', code)).toEqual([0.01, 25n, 250n]);
  }
  expect(inWhole('testnet', 'XLM')).toEqual([0.1, 1_000n, 100_000n]);
  expect(inWhole('testnet', 'USDC')).toEqual([0.01, 1_000n, 100_000n]);
});
