import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { contractLimits } from '@commend/core/money';
import type { Currency, Network } from '@commend/core/networks';
import {
  Account,
  Address,
  authorizeEntry,
  BASE_FEE,
  Contract,
  inspectAuthEntry,
  Keypair,
  nativeToScVal,
  Operation,
  rpc,
  scValToNative,
  TransactionBuilder,
  xdr,
} from '@stellar/stellar-sdk';

/** The file that `scripts/deploy.ts` built. A test compares its hash with docs/PROOF.md. */
export const TIPJAR_WASM = readFileSync(
  new URL('../../contracts/tipjar/tipjar.wasm', import.meta.url),
);

const address = (value: string) => new Address(value).toScVal();
const i128 = (value: bigint) => nativeToScVal(value, { type: 'i128' });
const u64 = (value: number) => nativeToScVal(value, { type: 'u64' });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Setting up throwaway testnet accounts and contracts. Real payments go through submitter.ts. */
export function openTestnet(network: Network) {
  if (network.name !== 'testnet') throw new Error('This is only for testnet');
  const server = new rpc.Server(network.rpcUrl, { timeout: 30_000 });
  /** Each account's last used sequence number, since the RPC can lag behind our own transactions. */
  const sequences = new Map<string, bigint>();

  async function sequenceOf(publicKey: string): Promise<bigint> {
    const known = sequences.get(publicKey);
    if (known !== undefined) return known;
    return BigInt((await server.getAccount(publicKey)).sequenceNumber());
  }

  const isOnLedger = async (key: xdr.LedgerKey) =>
    (await server.getLedgerEntries(key)).entries.length > 0;

  /** Signs with `source` and any others who must agree, sends, and waits for the ledger. */
  async function run(source: Keypair, operations: xdr.Operation[], others: Keypair[] = []) {
    const from = source.publicKey();
    const sequence = await sequenceOf(from);
    const build = (list: xdr.Operation[]) => {
      const builder = new TransactionBuilder(new Account(from, `${sequence}`), {
        fee: `${Number(BASE_FEE) * 100}`,
        networkPassphrase: network.passphrase,
      }).setTimeout(60);
      for (const operation of list) builder.addOperation(operation);
      return builder.build();
    };
    const simulate = async (list: xdr.Operation[]) => {
      const draft = build(list);
      const simulation = await server.simulateTransaction(draft);
      if (rpc.Api.isSimulationError(simulation)) throw new Error(simulation.error.split('\n')[0]);
      return { draft, simulation };
    };

    let transaction = build(operations);
    const [first] = transaction.operations;
    if (first?.type === 'invokeHostFunction') {
      let { draft, simulation } = await simulate(operations);
      const auth = simulation.result?.auth ?? [];
      if (auth.some((entry) => inspectAuthEntry(entry).address)) {
        const until = simulation.latestLedger + 100;
        const signed = await Promise.all(
          auth.map((entry) => {
            const { address: who } = inspectAuthEntry(entry);
            if (!who) return entry;
            const signer = others.find((keypair) => keypair.publicKey() === who);
            if (!signer) throw new Error(`Nobody here can sign for ${who}`);
            return authorizeEntry(entry, signer, until, network.passphrase);
          }),
        );
        // Again with the signatures, so that the cost of checking them is included.
        const withAuth = Operation.invokeHostFunction({ func: first.func, auth: signed });
        ({ draft, simulation } = await simulate([withAuth]));
      }
      transaction = rpc.assembleTransaction(draft, simulation).build();
      transaction.sign(source);
    } else {
      transaction.sign(source, ...others);
    }

    // Forgotten unless this succeeds, so that a retry asks the network again.
    sequences.delete(from);
    let sent = await server.sendTransaction(transaction);
    for (let attempt = 1; sent.status === 'TRY_AGAIN_LATER' && attempt < 10; attempt++) {
      await sleep(2000);
      sent = await server.sendTransaction(transaction);
    }
    if (sent.status === 'ERROR') {
      throw new Error(`Not accepted: ${sent.errorResult?.result.type ?? 'no reason given'}`);
    }
    const result = await server.pollTransaction(sent.hash, { attempts: 75 });
    if (result.status !== 'SUCCESS') throw new Error(`Transaction ${sent.hash}: ${result.status}`);
    sequences.set(from, sequence + 1n);
    return {
      hash: sent.hash,
      value: result.returnValue && (scValToNative(result.returnValue) as unknown),
    };
  }

  return {
    server,
    run,

    /** From the testnet faucet. An account that exists already is left as it is. */
    async fund(publicKey: string): Promise<void> {
      const accountId = Keypair.fromPublicKey(publicKey).xdrPublicKey();
      const key = xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId }));
      if (!(await isOnLedger(key))) await server.requestAirdrop(publicKey);
    },

    exists: (contractId: string) => isOnLedger(new Contract(contractId).getFootprint()),

    /** Creates a new tipjar. The code is uploaded only if testnet doesn't have it yet. */
    async deploy(admin: Keypair, operator: string): Promise<string> {
      const wasmHash = createHash('sha256').update(TIPJAR_WASM).digest();
      const code = new xdr.LedgerKeyContractCode({ hash: new xdr.Hash(wasmHash) });
      if (!(await isOnLedger(xdr.LedgerKey.contractCode(code))))
        await run(admin, [Operation.uploadContractWasm({ wasm: TIPJAR_WASM })]);
      const { value } = await run(admin, [
        Operation.createCustomContract({
          address: new Address(admin.publicKey()),
          wasmHash,
          salt: Keypair.random().rawPublicKey(),
          constructorArgs: [address(admin.publicKey()), address(operator)],
        }),
      ]);
      return value as string;
    },

    list(contractId: string, admin: Keypair, { code, token }: Currency) {
      const { minTip, maxTip, escrowCap } = contractLimits('testnet', code);
      return run(admin, [
        new Contract(contractId).call(
          'set_token',
          address(token),
          xdr.ScVal.scvBool(true),
          ...[minTip, maxTip, escrowCap].map(i128),
        ),
      ]);
    },

    linkWallet: (contractId: string, operator: Keypair, githubId: number, wallet: Keypair) =>
      run(
        operator,
        [new Contract(contractId).call('link_wallet', u64(githubId), address(wallet.publicKey()))],
        [wallet],
      ),

    async openTab(
      contractId: string,
      owner: Keypair,
      githubId: number,
      token: string,
      limits: { budget: bigint; perTip: bigint; perDay: bigint; days: number },
    ) {
      const { sequence } = await server.getLatestLedger();
      return run(owner, [
        new Contract(contractId).call(
          'open_tab',
          ...[address(owner.publicKey()), u64(githubId), address(token)],
          ...[limits.budget, limits.perTip, limits.perDay].map(i128),
          xdr.ScVal.scvU32(sequence + limits.days * 17_280),
        ),
      ]);
    },
  };
}
