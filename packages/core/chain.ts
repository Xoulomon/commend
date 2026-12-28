import {
  Account,
  Address,
  Asset,
  BASE_FEE,
  Contract,
  Keypair,
  Operation,
  SorobanDataBuilder,
  StrKey,
  Transaction,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from '@stellar/stellar-sdk';
import type { Currency, Network } from './networks.ts';

/** In the order of the contract's `Error` enum, which starts at 1. */
const CONTRACT_ERRORS = [
  ...['Paused', 'TokenNotAllowed', 'AmountInvalid', 'AboveMaxTip', 'TabMissing', 'TabExists'],
  ...['TabExpired', 'WrongSender', 'AbovePerTipCap', 'AboveDailyCap', 'AboveBudget'],
  ...['DuplicateTip', 'TooManyLegs', 'EscrowFull', 'WalletMissing', 'WalletExists'],
  ...['RelinkPending', 'RelinkNotReady', 'NotHeld', 'NotExpired', 'NoRefundAddress'],
];

/** The contract, or a token it called, said no. Trying again won't help; anything else might. */
export class Refused extends Error {
  readonly code: string;
  /** The cap in question and what was left of it, where that explains the refusal. */
  readonly limits: { errorLimit?: bigint | null; errorLeft?: bigint };
  constructor(code: string, limits: Refused['limits'] = {}) {
    super(`The contract refused: ${code}`);
    this.code = code;
    this.limits = limits;
  }
}

export interface ChainTip {
  receiver: number;
  token: string;
  amount: bigint;
  refundTo: string | null;
  expiresAt: Date;
  status: 'Held' | 'Paid' | 'Refunded';
}
export interface ChainTab {
  githubId: number;
  remaining: bigint;
  perTipCap: bigint | null;
  dailyCap: bigint | null;
  spentToday: bigint;
  liveUntilLedger: number;
}
export interface ChainWallet {
  address: string;
  relink: { address: string; readyAt: Date } | null;
}
export interface ChainEvent {
  id: string;
  ledger: number;
  txHash: string;
  type: string;
  topics: unknown[];
  fields: Record<string, unknown>;
}
export interface Leg {
  tipId: string;
  receiver: number;
  amount: bigint;
}
/** A signed transaction, not yet sent. */
export interface Prepared {
  txHash: string;
  envelope: string;
  validUntil: Date;
}
export type TxResult =
  | { status: 'SUCCESS' | 'FAILED'; ledger: number }
  /** Not in any ledger up to the one that closed at `closedAt`. */
  | { status: 'NOT_FOUND'; closedAt: Date };

export type Chain = ReturnType<typeof openChain>;

const VALID_SECONDS = 60;
const DAY_MS = 86_400_000;
/** The most we bid for inclusion, in stroops. The network charges only what it needs. */
const FEE = `${Number(BASE_FEE) * 100}`;
const LEDGERS_PER_DAY = 17_280;
/** The contract's own rule: below a month of life, extend to four. */
const EXTEND_BELOW = 30 * LEDGERS_PER_DAY;
const EXTEND_TO = 120 * LEDGERS_PER_DAY;
const MAX_KEYS = 200;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const symbol = (name: string) => xdr.ScVal.scvSymbol(name);
const u64 = (value: number) => nativeToScVal(value, { type: 'u64' });
const i128 = (value: bigint) => nativeToScVal(value, { type: 'i128' });
const address = (value: string) => new Address(value).toScVal();
const bytes = (hex: string) => xdr.ScVal.scvBytes(Buffer.from(hex, 'hex'));

const tipKey = (id: string) => xdr.ScVal.scvVec([symbol('Tip'), bytes(id)]);
const walletKey = (githubId: number) => xdr.ScVal.scvVec([symbol('Wallet'), u64(githubId)]);
const relinkKey = (githubId: number) => xdr.ScVal.scvVec([symbol('Relink'), u64(githubId)]);
const tabKey = (owner: string, token: string) =>
  xdr.ScVal.scvVec([symbol('Tab'), address(owner), address(token)]);

/** One network's contract, seen through one RPC server and signed for by the operator. */
export function openChain(network: Network, contractId: string, operator: Keypair) {
  const contract = new Contract(contractId);
  const server = new rpc.Server(network.rpcUrl, {
    allowHttp: network.rpcUrl.startsWith('http://'),
    timeout: 15_000,
  });
  /** The newest ledger any answer came from. The public RPC is several servers, and a slower one
   * must not hide what a faster one already showed us. */
  let seen = 0;

  /** Every call here can be repeated safely, so a brief failure is retried on the spot. */
  async function ask<T>(request: () => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await request();
      } catch (error) {
        // JSON-RPC failures arrive as plain objects.
        const { message } = error as { message?: string };
        if (attempt === 4) throw new Error(`Stellar RPC: ${message}`, { cause: error });
        await sleep(400 * 2 ** attempt);
      }
    }
  }

  /** Repeats a read until it comes from a server that has caught up. Otherwise a Tab opened a moment
   * ago could look missing, and a tip would fail for good. */
  async function upToDate<T extends { latestLedger: number }>(request: () => Promise<T>) {
    for (let attempt = 1; ; attempt++) {
      const answer = await ask(request);
      if (answer.latestLedger >= seen) {
        seen = answer.latestLedger;
        return answer;
      }
      if (attempt === 15) throw new Error('Stellar RPC is behind');
      await sleep(1000);
    }
  }

  const entries = (keys: xdr.LedgerKey[]) => upToDate(() => server.getLedgerEntries(...keys));

  const contractKey = (key: xdr.ScVal) =>
    xdr.LedgerKey.contractData(
      new xdr.LedgerKeyContractData({
        contract: contract.address().toScAddress(),
        key,
        durability: xdr.ContractDataDurability.persistent,
      }),
    );

  /** Reads contract entries, in the order asked. Null where there is none. */
  async function read(keys: xdr.ScVal[]) {
    const wanted = keys.map(contractKey);
    const found = new Map<string, { value: any; liveUntil: number }>(); // eslint-disable-line @typescript-eslint/no-explicit-any
    let latest = seen;
    for (let from = 0; from < wanted.length; from += MAX_KEYS) {
      const answer = await entries(wanted.slice(from, from + MAX_KEYS));
      latest = answer.latestLedger;
      for (const { key, val, liveUntilLedgerSeq } of answer.entries) {
        if (val.type !== 'contractData') continue;
        found.set(key.toXdr('base64'), {
          value: scValToNative(val.value.val),
          liveUntil: liveUntilLedgerSeq ?? Infinity,
        });
      }
    }
    return {
      latest,
      entries: wanted.map((key) => ({ key, ...found.get(key.toXdr('base64')) })),
    };
  }

  /** The time of the newest ledger, by which the network judges time limits. */
  const now = async () => Number((await ask(() => server.getLatestLedger())).closeTime);

  async function simulate(operation: xdr.Operation, source: Account, validUntil: number) {
    const draft = new TransactionBuilder(source, {
      fee: FEE,
      networkPassphrase: network.passphrase,
    })
      .addOperation(operation)
      .setTimebounds(0, validUntil)
      .build();
    const simulation = await upToDate(() => server.simulateTransaction(draft));
    if (rpc.Api.isSimulationError(simulation)) throw refusal(simulation, contractId);
    return { draft, simulation };
  }

  function sign(transaction: Transaction, validUntil: number): Prepared {
    transaction.sign(operator);
    return {
      txHash: Buffer.from(transaction.hash()).toString('hex'),
      envelope: transaction.toXdr(),
      validUntil: new Date(validUntil * 1000),
    };
  }

  /** The operator's account, read directly because the SDK reports any failure as "not found". */
  async function operatorAccount(): Promise<Account> {
    const key = xdr.LedgerKey.account(
      new xdr.LedgerKeyAccount({ accountId: operator.xdrPublicKey() }),
    );
    const [entry] = (await entries([key])).entries;
    if (entry?.val.type !== 'account') throw new Error('The operator account is not funded');
    return new Account(operator.publicKey(), entry.val.value.seqNum.toString());
  }

  return {
    network,
    contractId,

    /** Between two looks for a transaction. Ledgers close about every five seconds. */
    pause: () => sleep(1000),

    async getTips(ids: string[]): Promise<Map<string, ChainTip>> {
      const { entries } = await read(ids.map(tipKey));
      const tips = new Map<string, ChainTip>();
      entries.forEach(({ value }, index) => {
        if (!value) return;
        tips.set(ids[index]!, {
          receiver: Number(value.receiver),
          token: value.token,
          amount: value.amount,
          refundTo: value.refund_to ?? null,
          expiresAt: new Date(Number(value.expires_at) * 1000),
          status: (['Held', 'Paid', 'Refunded'] as const)[value.status as number]!,
        });
      });
      return tips;
    },

    async getTab(owner: string, token: string): Promise<ChainTab | null> {
      const { value } = (await read([tabKey(owner, token)])).entries[0]!;
      if (!value) return null;
      return {
        githubId: Number(value.github_id),
        remaining: value.remaining,
        perTipCap: value.per_tip_cap ?? null,
        dailyCap: value.daily_cap ?? null,
        // The contract resets its count only when the next tip arrives.
        spentToday: Number(value.day) === Math.floor(Date.now() / DAY_MS) ? value.day_spent : 0n,
        liveUntilLedger: value.live_until_ledger,
      };
    },

    async getWallet(githubId: number): Promise<ChainWallet | null> {
      const { entries } = await read([walletKey(githubId), relinkKey(githubId)]);
      const [wallet, relink] = entries.map(({ value }) => value);
      if (!wallet) return null;
      return {
        address: wallet,
        relink: relink && {
          address: relink.new_wallet,
          readyAt: new Date(Number(relink.ready_at) * 1000),
        },
      };
    },

    /** Builds, simulates and signs a call from the operator. Sends nothing. */
    async prepare(operation: xdr.Operation): Promise<Prepared> {
      const [account, time] = await Promise.all([operatorAccount(), now()]);
      const validUntil = time + VALID_SECONDS;
      const { draft, simulation } = await simulate(operation, account, validUntil);
      return sign(rpc.assembleTransaction(draft, simulation).build(), validUntil);
    },

    /** Prepares to lengthen the life of held tips and linked wallets that have under a month left.
     * Null when there are none. */
    async prepareExtension(tipIds: string[], githubIds: number[]): Promise<Prepared | null> {
      const { latest, entries } = await read([...tipIds.map(tipKey), ...githubIds.map(walletKey)]);
      const due = entries
        .filter(({ liveUntil }) => liveUntil !== undefined && liveUntil < latest + EXTEND_BELOW)
        .slice(0, MAX_KEYS / 2);
      if (due.length === 0) return null;
      const [account, time] = await Promise.all([operatorAccount(), now()]);
      const validUntil = time + VALID_SECONDS;
      const draft = new TransactionBuilder(account, {
        fee: FEE,
        networkPassphrase: network.passphrase,
      })
        .addOperation(Operation.extendFootprintTtl({ extendTo: EXTEND_TO }))
        .setSorobanData(new SorobanDataBuilder().setReadOnly(due.map(({ key }) => key)).build())
        .setTimebounds(0, validUntil)
        .build();
      const simulation = await ask(() => server.simulateTransaction(draft));
      if (rpc.Api.isSimulationError(simulation)) throw new Error(simulation.error);
      return sign(rpc.assembleTransaction(draft, simulation).build(), validUntil);
    },

    /** Safe to repeat: the same envelope can be in the ledger only once. */
    async send(envelope: string): Promise<string> {
      const transaction = TransactionBuilder.fromXDR(envelope, network.passphrase);
      return (await ask(() => server.sendTransaction(transaction))).status;
    },

    async getTransaction(hash: string): Promise<TxResult> {
      const answer = await ask(() => server.getTransaction(hash));
      seen = Math.max(seen, answer.latestLedger);
      if (answer.status !== rpc.Api.GetTransactionStatus.NOT_FOUND) {
        return { status: answer.status, ledger: answer.ledger };
      }
      return { status: 'NOT_FOUND', closedAt: new Date(answer.latestLedgerCloseTime * 1000) };
    },

    /** The contract's events after `cursor`, or from the oldest the RPC still has. */
    async getEvents(cursor: string | null, limit: number) {
      const filters: rpc.Api.EventFilter[] = [{ type: 'contract', contractIds: [contractId] }];
      const page = await ask(async () => {
        if (cursor) return server.getEvents({ filters, cursor, limit });
        // A few ledgers in, so the oldest can't disappear between the two calls.
        const { oldestLedger } = await server.getHealth();
        return server.getEvents({ filters, startLedger: oldestLedger + 20, limit });
      });
      seen = Math.max(seen, page.latestLedger);
      const events = page.events.map((event): ChainEvent => {
        const [type, ...topics] = event.topic.map((topic) => plain(scValToNative(topic)));
        return {
          id: event.id,
          ledger: event.ledger,
          txHash: event.txHash,
          type: type as string,
          topics,
          fields: (plain(scValToNative(event.value)) ?? {}) as Record<string, unknown>,
        };
      });
      // One call covers a limited range of ledgers. The cursor's upper half is the ledger it reached.
      const reached = Number(BigInt(page.cursor.split('-')[0]!) >> 32n);
      return { events, cursor: page.cursor, more: reached < page.latestLedger - 1 };
    },

    /** The oldest ledger whose events the RPC still has, about seven days back. */
    oldestLedger: async () => (await ask(() => server.getHealth())).oldestLedger,

    /** US dollars with 14 decimals, from the on-chain oracle. */
    async getPrice(of: 'xlm' | 'eur'): Promise<{ price: bigint; at: Date } | null> {
      const asset = xdr.ScVal.scvVec([symbol('Other'), symbol(of.toUpperCase())]);
      const { simulation } = await simulate(
        new Contract(network.oracles[of]).call('lastprice', asset),
        // Reading needs a source account but not a real one.
        new Account(operator.publicKey(), '0'),
        0,
      );
      const value = simulation.result && scValToNative(simulation.result.retval);
      return value && { price: value.price, at: new Date(Number(value.timestamp) * 1000) };
    },

    /** Why a token refused to pay from a Tab: the contract can't tell these apart. */
    async explainTokenRefusal(owner: string, currency: Currency, amount: bigint) {
      const { issuer, code, token } = currency;
      const read = async (call: string, ...args: xdr.ScVal[]): Promise<bigint> => {
        const { simulation } = await simulate(
          new Contract(token).call(call, ...args),
          new Account(operator.publicKey(), '0'),
          0,
        );
        return scValToNative(simulation.result!.retval);
      };
      const allowance = await read('allowance', address(owner), address(contractId));
      if (allowance < amount) return 'ApprovalMissing';
      if (!issuer || !StrKey.isValidEd25519PublicKey(owner)) return 'LowBalance';
      // A frozen or missing trustline reads the same to the person: the money can't be spent.
      const asset = new Asset(code, issuer);
      const line = await ask(() => server.getAssetBalance(owner, asset, network.passphrase));
      return line.balanceEntry && !line.balanceEntry.authorized ? 'BalanceFrozen' : 'LowBalance';
    },

    tipFromTab: (owner: string, githubId: number, token: string, legs: Leg[]) =>
      contract.call(
        'tip_from_tab',
        address(owner),
        u64(githubId),
        address(token),
        xdr.ScVal.scvVec(
          legs.map(({ tipId, receiver, amount }) =>
            nativeToScVal(
              { amount: i128(amount), receiver: u64(receiver), tip_id: bytes(tipId) },
              { type: { amount: ['symbol'], receiver: ['symbol'], tip_id: ['symbol'] } },
            ),
          ),
        ),
      ),

    refund: (tipId: string) => contract.call('refund', bytes(tipId)),
  };
}

/** The first line of a failed simulation is `HostError: Error(Contract, #9)`. A token's own error
 * passes through the contract with its number unchanged, and the two number their errors alike. The
 * first error event names the contract that raised it. */
export function refusal(
  { error, events }: Pick<rpc.Api.SimulateTransactionErrorResponse, 'error' | 'events'>,
  contractId: string,
): Error {
  const code = /^HostError: Error\(Contract, #(\d+)\)/.exec(error)?.[1];
  if (!code) return new Error(`Simulation failed: ${error.split('\n')[0]}`);
  const raised = events.find(({ event }) => {
    const [first] = event.body.value.topics;
    return first?.type === 'scvSymbol' && scValToNative(first) === 'error';
  });
  const by = raised?.event.contractId;
  if (by && Address.contract(by.toBytes()).toString() !== contractId) {
    return new Refused('TokenRefused');
  }
  return new Refused(CONTRACT_ERRORS[Number(code) - 1] ?? 'Unknown');
}

/** Decoded values as JSON can hold them: big integers as decimal strings, bytes as hex. */
function plain(value: unknown): unknown {
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Uint8Array) return Buffer.from(value).toString('hex');
  if (Array.isArray(value)) return value.map(plain);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, plain(inner)]));
  }
  return value;
}
