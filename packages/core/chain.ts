import { createHash } from 'node:crypto';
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
  authorizeEntry,
  buildAuthorizationEntryPreimage,
  inspectAuthEntry,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from '@stellar/stellar-sdk';
import { formatAmount, UNIT } from './money.ts';
import { depositNonce } from './ids.ts';
import type { Currency, Env, Network, Networks } from './networks.ts';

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
/** The contract's limits for one tip. */
export interface ChainToken {
  isEnabled: boolean;
  minTip: bigint;
  maxTip: bigint;
}
export interface Prepared {
  txHash: string;
  envelope: string;
  validUntil: Date;
}
/** What a Tab's owner signs for. A null cap is off. */
export interface Limits {
  budget: bigint;
  perTipCap: bigint | null;
  dailyCap: bigint | null;
  liveUntilLedger: number;
}
/** A currency the account can hold: its balance, or null without a trustline. */
export type Holdings = Map<string, { balance: bigint; isFrozen: boolean } | null>;
export type TxResult =
  | { status: 'SUCCESS' | 'FAILED'; ledger: number }
  /** Not in any ledger up to the one that closed at `closedAt`. */
  | { status: 'NOT_FOUND'; closedAt: Date };

export type Chain = ReturnType<typeof openChain>;

const VALID_SECONDS = 60;
/** People need longer: they read, unlock a wallet and sign. */
const WALLET_VALID_SECONDS = 300;
/** How far ahead of the operator's other work a sponsorship takes its sequence number. */
const SEQUENCE_GAP = 10_000n;
const DAY_MS = 86_400_000;
/** The most we bid for inclusion, in stroops. The network charges only what it needs. */
const FEE = `${Number(BASE_FEE) * 100}`;
const LEDGERS_PER_DAY = 17_280;
/** The contract's own rule: below a month of life, extend to four. */
const EXTEND_BELOW = 30 * LEDGERS_PER_DAY;
const EXTEND_TO = 120 * LEDGERS_PER_DAY;
/** The contract's code costs about 24 XLM to renew for 90 days, and the contract itself bills that to
 * whoever calls it in its last month. The weekly job gets there first, so it is never a tipper. */
const RENEW_CONTRACT_DAYS = 45;
/** No call here should cost more than 1 XLM, so a higher bill is a fault and nobody should sign it. */
const MOST_FEE = 5n * UNIT;
const MAX_KEYS = 200;
const NO_HASH = '0'.repeat(64);

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const symbol = (name: string) => xdr.ScVal.scvSymbol(name);
const u64 = (value: number) => nativeToScVal(value, { type: 'u64' });
const i128 = (value: bigint) => nativeToScVal(value, { type: 'i128' });
const address = (value: string) => new Address(value).toScVal();
const optional = <T>(value: T | null, toScVal: (value: T) => xdr.ScVal) =>
  value === null ? xdr.ScVal.scvVoid() : toScVal(value);
const bytes = (hex: string) => xdr.ScVal.scvBytes(Buffer.from(hex, 'hex'));

const accountId = (publicKey: string) => Keypair.fromPublicKey(publicKey).xdrPublicKey();
const accountKey = (publicKey: string) =>
  xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId: accountId(publicKey) }));
const tipKey = (id: string) => xdr.ScVal.scvVec([symbol('Tip'), bytes(id)]);
const tokenKey = (token: string) => xdr.ScVal.scvVec([symbol('Token'), address(token)]);
const walletKey = (githubId: number) => xdr.ScVal.scvVec([symbol('Wallet'), u64(githubId)]);
const relinkKey = (githubId: number) => xdr.ScVal.scvVec([symbol('Relink'), u64(githubId)]);
const tabKey = (owner: string, token: string) =>
  xdr.ScVal.scvVec([symbol('Tab'), address(owner), address(token)]);

const limitArgs = ({ budget, perTipCap, dailyCap, liveUntilLedger }: Limits) => [
  i128(budget),
  optional(perTipCap, i128),
  optional(dailyCap, i128),
  xdr.ScVal.scvU32(liveUntilLedger),
];

/** The ID that the contract gives a tip sent straight from a wallet. */
export const walletTipId = (payer: string, nonce: string) =>
  createHash('sha256')
    .update('wallet')
    .update(address(payer).toXdr())
    .update(Buffer.from(nonce, 'hex'))
    .digest('hex');

/** One for each network that has a contract, and an operator to sign for it. */
export function openChains(networks: Networks, secrets: Env): Chain[] {
  return [networks.testnet, networks.mainnet].flatMap((network) => {
    const secret = network && secrets[`${network.name.toUpperCase()}_OPERATOR_SECRET`];
    if (!network?.contractId || !secret) return [];
    const deposit = secrets[`${network.name.toUpperCase()}_DEPOSIT_SECRET`];
    return [
      openChain(
        network,
        network.contractId,
        Keypair.fromSecret(secret),
        deposit ? Keypair.fromSecret(deposit) : null,
      ),
    ];
  });
}

/** One network's contract, seen through one RPC server and signed for by the operator. Without a
 * deposit account there are no QR tips. */
export function openChain(
  network: Network,
  contractId: string,
  operator: Keypair,
  deposit: Keypair | null = null,
) {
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

  /** The time of the newest ledger, by which the network judges time limits. Asking for a transaction
   * that doesn't exist is the small way to learn it: `getLatestLedger` sends the whole ledger. */
  const now = async () =>
    Number((await ask(() => server.getTransaction(NO_HASH))).latestLedgerCloseTime);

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
    const cost = BigInt(simulation.minResourceFee);
    if (cost > MOST_FEE) throw new Error(`The fee would be ${formatAmount(cost)} XLM`);
    return { draft, simulation };
  }

  /** Signs the parts of a call that need one of our own accounts besides the transaction's source. */
  async function authorize(
    first: Awaited<ReturnType<typeof simulate>>,
    signer: Keypair,
    seconds: number,
    source: () => Account,
    validUntil: number,
  ) {
    const auth = first.simulation.result?.auth ?? [];
    const isOurs = (entry: xdr.SorobanAuthorizationEntry) =>
      inspectAuthEntry(entry).address === signer.publicKey();
    const [call] = first.draft.operations;
    if (!auth.some(isOurs) || call?.type !== 'invokeHostFunction') return first;
    // Only what the simulation itself asked for. Entries that came with the call may be anyone's, and
    // our signature on one would let them make that call in our name.
    if (call.auth?.length) throw new Refused('BadSignature');
    const until = first.simulation.latestLedger + (2 * seconds) / 5;
    const signed = await Promise.all(
      auth.map((entry) =>
        isOurs(entry) ? authorizeEntry(entry, signer, until, network.passphrase) : entry,
      ),
    );
    // Again with the signature, so that the cost of checking it is included.
    return simulate(invocation(call.func, signed), source(), validUntil);
  }

  function sign(transaction: Transaction, validUntil: number): Prepared {
    transaction.sign(operator);
    return {
      txHash: Buffer.from(transaction.hash()).toString('hex'),
      envelope: transaction.toXdr(),
      validUntil: new Date(validUntil * 1000),
    };
  }

  /** Read directly, because the SDK reports any failure as "not found". */
  async function sequenceOf(publicKey: string): Promise<bigint | null> {
    const [entry] = (await entries([accountKey(publicKey)])).entries;
    return entry?.val.type === 'account' ? BigInt(entry.val.value.seqNum.toString()) : null;
  }

  async function operatorAccount(): Promise<Account> {
    const sequence = await sequenceOf(operator.publicKey());
    if (sequence === null) throw new Error('The operator account is not funded');
    return new Account(operator.publicKey(), `${sequence}`);
  }

  /** Calls a function that only reads. The source has to be given, but need not exist. */
  async function view<T>(of: string, call: string, ...args: xdr.ScVal[]): Promise<T> {
    const operation = new Contract(of).call(call, ...args);
    const { simulation } = await simulate(operation, new Account(operator.publicKey(), '0'), 0);
    return scValToNative(simulation.result!.retval);
  }

  /** The contract's own entry and its code, if their rent runs out before `days` have passed. */
  async function contractKeysDue(days: number): Promise<xdr.LedgerKey[]> {
    const instanceKey = contract.getFootprint();
    const [instance] = (await entries([instanceKey])).entries;
    const value = instance?.val.type === 'contractData' ? instance.val.value.val : null;
    if (value?.type !== 'scvContractInstance') throw new Error('The contract is not on the ledger');
    const { executable } = value.value;
    if (executable.type !== 'contractExecutableWasm') throw new Error('The contract has no code');
    const hash = executable.wasmHash;
    const codeKey = xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash }));
    const answer = await entries([instanceKey, codeKey]);
    return answer.entries
      .filter(
        ({ liveUntilLedgerSeq: until }) => until! < answer.latestLedger + days * LEDGERS_PER_DAY,
      )
      .map(({ key }) => key);
  }

  const allowance = (owner: string, token: string) =>
    view<bigint>(token, 'allowance', address(owner), address(contractId));

  /** For a wallet to sign. Its hash is what the server later recognises it by. */
  const unsigned = (transaction: Transaction, validUntil: number): Prepared => ({
    txHash: Buffer.from(transaction.hash()).toString('hex'),
    envelope: transaction.toXdr(),
    validUntil: new Date(validUntil * 1000),
  });

  const invocation = (func: xdr.HostFunction, auth: xdr.SorobanAuthorizationEntry[]) =>
    Operation.invokeHostFunction({ func, auth });

  return {
    network,
    contractId,
    /** Where QR payments arrive. Null when they are off. */
    depositAddress: deposit?.publicKey() ?? null,

    /** The nonce that sends one QR payment on, and no other. */
    depositNonce(operationId: string): string {
      if (!deposit) throw new Error('There is no deposit account');
      return depositNonce(deposit.rawSecretKey(), network.name, operationId);
    },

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

    async getToken(token: string): Promise<ChainToken | null> {
      const { value } = (await read([tokenKey(token)])).entries[0]!;
      return value && { isEnabled: value.enabled, minTip: value.min_tip, maxTip: value.max_tip };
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

    /** The same for a call that spends from the deposit account. The operator still pays the fee. */
    async prepareFromDeposit(operation: xdr.Operation): Promise<Prepared> {
      if (!deposit) throw new Error('There is no deposit account');
      const [account, time] = await Promise.all([operatorAccount(), now()]);
      const source = () => new Account(account.accountId(), account.sequenceNumber());
      const validUntil = time + VALID_SECONDS;
      const { draft, simulation } = await authorize(
        await simulate(operation, source(), validUntil),
        ...([deposit, VALID_SECONDS, source, validUntil] as const),
      );
      return sign(rpc.assembleTransaction(draft, simulation).build(), validUntil);
    },

    /** Prepares to lengthen the life of held tips and linked wallets that have under a month left, and
     * of the contract itself. Null when nothing is due. */
    async prepareExtension(tipIds: string[], githubIds: number[]): Promise<Prepared | null> {
      const { latest, entries } = await read([...tipIds.map(tipKey), ...githubIds.map(walletKey)]);
      const due = [
        ...(await contractKeysDue(RENEW_CONTRACT_DAYS)),
        ...entries
          .filter(({ liveUntil }) => liveUntil !== undefined && liveUntil < latest + EXTEND_BELOW)
          .map(({ key }) => key),
      ].slice(0, MAX_KEYS / 2);
      if (due.length === 0) return null;
      const [account, time] = await Promise.all([operatorAccount(), now()]);
      const validUntil = time + VALID_SECONDS;
      const draft = new TransactionBuilder(account, {
        fee: FEE,
        networkPassphrase: network.passphrase,
      })
        .addOperation(Operation.extendFootprintTtl({ extendTo: EXTEND_TO }))
        .setSorobanData(new SorobanDataBuilder().setReadOnly(due).build())
        .setTimebounds(0, validUntil)
        .build();
      const simulation = await ask(() => server.simulateTransaction(draft));
      if (rpc.Api.isSimulationError(simulation)) throw new Error(simulation.error);
      return sign(rpc.assembleTransaction(draft, simulation).build(), validUntil);
    },

    /** Safe to repeat: the same envelope can be in the ledger only once. The reason is Stellar's
     * name for what is wrong, such as txInsufficientBalance. */
    async send(envelope: string): Promise<{ status: string; reason: string | null }> {
      const transaction = TransactionBuilder.fromXdr(envelope, network.passphrase);
      const { status, errorResult } = await ask(() => server.sendTransaction(transaction));
      return { status, reason: errorResult?.result.type ?? null };
    },

    /** Builds a contract call for a wallet to sign as the transaction's source, which also covers
     * the calls inside it. Where the contract wants the operator too, that is signed here. */
    async prepareForWallet(wallet: string, operation: xdr.Operation): Promise<Prepared> {
      const [sequence, time] = await Promise.all([sequenceOf(wallet), now()]);
      if (sequence === null) throw new Refused('AccountMissing');
      const source = () => new Account(wallet, `${sequence}`);
      const validUntil = time + WALLET_VALID_SECONDS;
      const { draft, simulation } = await authorize(
        await simulate(operation, source(), validUntil),
        ...([operator, WALLET_VALID_SECONDS, source, validUntil] as const),
      );
      return unsigned(rpc.assembleTransaction(draft, simulation).build(), validUntil);
    },

    /** Changing wallets needs both of them. The new one signs this message first, and then the
     * current one signs the transaction that carries it. */
    async askNewWallet(current: string, operation: xdr.Operation, newWallet: string) {
      const sequence = await sequenceOf(current);
      if (sequence === null) throw new Refused('AccountMissing');
      const { simulation } = await simulate(operation, new Account(current, `${sequence}`), 0);
      const auth = simulation.result?.auth ?? [];
      const entry = auth.find((each) => inspectAuthEntry(each).address === newWallet);
      if (!entry) throw new Error('The contract did not ask for the new wallet');
      const until = simulation.latestLedger + (2 * WALLET_VALID_SECONDS) / 5;
      const message = buildAuthorizationEntryPreimage(entry, until, network.passphrase);
      return {
        auth: auth.map((each) => each.toXdr('base64')),
        until,
        message: message.toXdr('base64'),
      };
    },

    async withNewWallet(
      operation: xdr.Operation,
      newWallet: string,
      proof: { auth: string[]; until: number; signature: string },
    ): Promise<xdr.Operation> {
      const signature = Buffer.from(proof.signature, 'base64');
      const isTheirs = (entry: xdr.SorobanAuthorizationEntry) => {
        const { credentialType, address: whose } = inspectAuthEntry(entry);
        return credentialType === 'sourceAccount' || whose === newWallet;
      };
      const signer = async () => ({ signature, publicKey: newWallet });
      const auth = await Promise.all(
        proof.auth.map(async (each) => {
          const entry = xdr.SorobanAuthorizationEntry.fromXdr(each, 'base64');
          // These come from the browser, so nobody else's may be among them, least of all ours.
          if (!isTheirs(entry)) throw new Refused('BadSignature');
          if (inspectAuthEntry(entry).address !== newWallet) return entry;
          return authorizeEntry(entry, signer, proof.until, network.passphrase);
        }),
      ).catch(() => {
        throw new Refused('BadSignature');
      });
      const { body } = operation;
      if (body.type !== 'invokeHostFunction') throw new Error('Not a contract call');
      return invocation(body.value.hostFunction, auth);
    },

    /** Gives a wallet an account and trustlines, with their reserves lent by the operator. Tips sent
     * while the person is signing don't spoil it, because its sequence number is far ahead. */
    async prepareSponsorship(wallet: string, currencies: Currency[]): Promise<Prepared> {
      const [sequence, existing, time] = await Promise.all([
        sequenceOf(operator.publicKey()),
        sequenceOf(wallet),
        now(),
      ]);
      if (sequence === null) throw new Error('The operator account is not funded');
      const validUntil = time + WALLET_VALID_SECONDS;
      const builder = new TransactionBuilder(
        new Account(operator.publicKey(), `${sequence + SEQUENCE_GAP}`),
        { fee: FEE, networkPassphrase: network.passphrase },
      )
        .setMinAccountSequence(`${sequence}`)
        .setTimebounds(0, validUntil)
        .addOperation(Operation.beginSponsoringFutureReserves({ sponsoredId: wallet }));
      if (existing === null) {
        builder.addOperation(
          Operation.createAccount({ destination: wallet, startingBalance: '0' }),
        );
      }
      for (const { code, issuer } of currencies) {
        const asset = new Asset(code, issuer!);
        builder.addOperation(Operation.changeTrust({ asset, source: wallet }));
      }
      builder.addOperation(Operation.endSponsoringFutureReserves({ source: wallet }));
      return unsigned(builder.build(), validUntil);
    },

    /** What a prepared sponsorship lends reserves for. */
    readSponsorship(envelope: string): { isNew: boolean; lines: number } {
      const { operations } = TransactionBuilder.fromXdr(envelope, network.passphrase);
      const having = (type: string) => operations.filter((each) => each.type === type).length;
      return { isNew: having('createAccount') > 0, lines: having('changeTrust') };
    },

    /** Lets a wallet hold a currency. The wallet pays for this one itself. */
    async prepareTrustline(wallet: string, { code, issuer }: Currency): Promise<Prepared> {
      const [sequence, time] = await Promise.all([sequenceOf(wallet), now()]);
      if (sequence === null) throw new Refused('AccountMissing');
      const validUntil = time + WALLET_VALID_SECONDS;
      const transaction = new TransactionBuilder(new Account(wallet, `${sequence}`), {
        fee: FEE,
        networkPassphrase: network.passphrase,
      })
        .addOperation(Operation.changeTrust({ asset: new Asset(code, issuer!) }))
        .setTimebounds(0, validUntil)
        .build();
      return unsigned(transaction, validUntil);
    },

    /** The hash of whatever a wallet sent back. Null if it can't be read. */
    hashOf(envelope: string): string | null {
      try {
        const transaction = TransactionBuilder.fromXdr(envelope, network.passphrase);
        return Buffer.from(transaction.hash()).toString('hex');
      } catch {
        return null;
      }
    },

    /** Takes only the wallet's signature from what came back, and puts it on the transaction we
     * prepared. Then the operator signs too, or pays the fee, where that was the arrangement. */
    complete(
      ours: string,
      theirs: string,
      wallet: string,
      operatorPart: 'none' | 'signs' | 'pays',
    ) {
      const transaction = TransactionBuilder.fromXdr(ours, network.passphrase) as Transaction;
      const signer = Keypair.fromPublicKey(wallet);
      const hash = transaction.hash();
      const signature = TransactionBuilder.fromXdr(theirs, network.passphrase).signatures.find(
        (each) => signer.verify(hash, each.signature.toBytes()),
      );
      if (!signature) throw new Refused('BadSignature');
      transaction.addDecoratedSignature(signature);
      if (operatorPart === 'signs') transaction.sign(operator);
      if (operatorPart !== 'pays') return transaction.toXdr();
      const bumped = TransactionBuilder.buildFeeBumpTransaction(
        operator.publicKey(),
        FEE,
        transaction,
        network.passphrase,
      );
      bumped.sign(operator);
      return bumped.toXdr();
    },

    /** What a wallet holds. Null when the account doesn't exist yet. */
    async getHoldings(wallet: string): Promise<Holdings | null> {
      const lines = network.currencies.filter(({ issuer }) => issuer);
      const keys = lines.map(({ code, issuer }) =>
        xdr.LedgerKey.trustline(
          new xdr.LedgerKeyTrustLine({
            accountId: accountId(wallet),
            asset: new Asset(code, issuer!).toTrustLineXdrObject(),
          }),
        ),
      );
      const answer = await entries([accountKey(wallet), ...keys]);
      const found = new Map(answer.entries.map(({ key, val }) => [key.toXdr('base64'), val]));
      const account = found.get(accountKey(wallet).toXdr('base64'));
      if (account?.type !== 'account') return null;
      const holdings: Holdings = new Map([
        ['XLM', { balance: BigInt(account.value.balance.toString()), isFrozen: false }],
      ]);
      lines.forEach(({ code, issuer }, index) => {
        const line = found.get(keys[index]!.toXdr('base64'));
        if (issuer === wallet) return;
        holdings.set(
          code,
          line?.type === 'trustline'
            ? {
                balance: BigInt(line.value.balance.toString()),
                isFrozen: (line.value.flags & 1) === 0,
              }
            : null,
        );
      });
      return holdings;
    },

    allowance,

    /** What the operator can still spend, without the reserves it keeps for itself and for the wallets
     * it set up. */
    async getOperatorFunds(): Promise<bigint> {
      const [entry] = (await entries([accountKey(operator.publicKey())])).entries;
      if (entry?.val.type !== 'account') return 0n;
      const { balance, numSubEntries, ext } = entry.val.value;
      const v2 = ext.type === 'v1' && ext.v1.ext.type === 'v2' ? ext.v1.ext.v2 : null;
      const lent = (v2?.numSponsoring ?? 0) - (v2?.numSponsored ?? 0);
      const spendable = balance - (UNIT / 2n) * BigInt(2 + numSubEntries + lent);
      return spendable > 0n ? spendable : 0n;
    },

    /** Where the ledger is, and how fast it has been moving, for turning dates into ledgers. */
    async getPace(): Promise<{ ledger: number; closedAt: Date; secondsPerLedger: number }> {
      const answer = await ask(() => server.getTransaction(NO_HASH));
      const seconds = answer.latestLedgerCloseTime - answer.oldestLedgerCloseTime;
      return {
        ledger: answer.latestLedger,
        closedAt: new Date(answer.latestLedgerCloseTime * 1000),
        secondsPerLedger: seconds / (answer.latestLedger - answer.oldestLedger),
      };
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
      const value = await view<{ price: bigint; timestamp: bigint } | null>(
        network.oracles[of],
        'lastprice',
        asset,
      );
      return value && { price: value.price, at: new Date(Number(value.timestamp) * 1000) };
    },

    /** Why a token refused to pay from a Tab: the contract can't tell these apart. */
    async explainTokenRefusal(owner: string, currency: Currency, amount: bigint) {
      const { issuer, code, token } = currency;
      if ((await allowance(owner, token)) < amount) return 'ApprovalMissing';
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
    claim: (tipIds: string[]) => contract.call('claim', xdr.ScVal.scvVec(tipIds.map(bytes))),

    openTab: (owner: string, githubId: number, token: string, limits: Limits) =>
      contract.call(
        'open_tab',
        ...[address(owner), u64(githubId), address(token), ...limitArgs(limits)],
      ),
    setLimits: (owner: string, token: string, limits: Limits) =>
      contract.call('set_limits', address(owner), address(token), ...limitArgs(limits)),
    closeTab: (owner: string, token: string) =>
      contract.call('close_tab', address(owner), address(token)),

    /** Straight from an account. If nobody claims it, it goes to `refundTo`, where there is one. */
    tip: (
      payer: string,
      nonce: string,
      receiver: number,
      token: string,
      amount: bigint,
      refundTo: string | null,
    ) =>
      contract.call(
        'tip',
        ...[address(payer), bytes(nonce), u64(receiver), address(token), i128(amount)],
        optional(refundTo, address),
      ),

    linkWallet: (githubId: number, wallet: string) =>
      contract.call('link_wallet', u64(githubId), address(wallet)),
    changeWallet: (githubId: number, newWallet: string) =>
      contract.call('change_wallet', u64(githubId), address(newWallet)),
    requestRelink: (githubId: number, newWallet: string) =>
      contract.call('request_relink', u64(githubId), address(newWallet)),
    cancelRelink: (githubId: number) => contract.call('cancel_relink', u64(githubId)),
    finishRelink: (githubId: number) => contract.call('finish_relink', u64(githubId)),
  };
}

/** What it would cost to put a contract's code on the ledger. Needs no key and sends nothing. */
export async function uploadCost(
  { rpcUrl, passphrase }: Pick<Network, 'rpcUrl' | 'passphrase'>,
  source: string,
  wasm: Buffer,
): Promise<bigint> {
  const draft = new TransactionBuilder(new Account(source, '0'), {
    ...{ fee: BASE_FEE, networkPassphrase: passphrase },
  })
    .addOperation(Operation.uploadContractWasm({ wasm }))
    .setTimeout(VALID_SECONDS)
    .build();
  const simulation = await new rpc.Server(rpcUrl).simulateTransaction(draft);
  if (rpc.Api.isSimulationError(simulation)) throw new Error(simulation.error);
  return BigInt(simulation.minResourceFee);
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
