import { randomBytes } from 'node:crypto';
import {
  Refused,
  walletTipId,
  type Chain,
  type ChainTab,
  type ChainTip,
  type ChainToken,
  type Leg,
} from '@commend/core/chain';
import { receiveComment, verifyCommand } from '@commend/core/commands';
import type { Db } from '@commend/core/db';
import { UNIT } from '@commend/core/money';
import { depositNonce } from '@commend/core/ids';
import { loadNetworks } from '@commend/core/networks';
import { commands, installations, repos, submissions, tabs, tips } from '@commend/core/schema';
import { fakeGitHub, people, samplePullRequest, sampleRepo } from '@commend/fixtures/github';
import { Keypair } from '@stellar/stellar-sdk';
import { asc, eq } from 'drizzle-orm';

export const networks = loadNetworks({});
export const network = networks.testnet;
export const github = fakeGitHub();
const depositKey = Keypair.random();
export const DEPOSIT = depositKey.publicKey();

interface FakeTransaction {
  sequence: number;
  validUntil: Date;
  apply: () => void;
}

/** A ledger in memory that keeps the promises the real one makes: a sequence number is used once,
 * a time limit is final, and a tip ID can't be paid twice. Time passes only when it is polled. */
export class FakeLedger {
  readonly tips = new Map<string, ChainTip>();
  readonly results = new Map<string, { status: 'SUCCESS' | 'FAILED'; ledger: number }>();
  readonly transactions = new Map<string, FakeTransaction>();
  /** Tip IDs in the order they were paid. A repeat would be a double payment. */
  readonly payments: string[] = [];
  readonly sent: string[] = [];
  now = new Date('2026-12-28T12:00:00Z').getTime();
  sequence = 0;
  ledger = 100;
  linked = new Set<number>();
  /** What the contract says about any Tab, for explaining a refusal. */
  tab: ChainTab | null = null;
  /** The contract's limits for one tip. */
  limits: ChainToken = { isEnabled: true, minTip: UNIT / 10n, maxTip: 1000n * UNIT };
  /** The refund address of each tip sent straight from an account. */
  readonly refundTo: (string | null)[] = [];
  /** How much time passes with each look for a transaction that isn't there. */
  tick = 25_000;

  /** Replace these to make something go wrong. */
  refuse: () => string | null = () => null;
  onSend: (hash: string) => 'accept' | 'drop' = () => 'accept';
  failNext = false;

  private include(hash: string) {
    const transaction = this.transactions.get(hash)!;
    if (this.results.has(hash) || transaction.sequence !== this.sequence + 1) return 'ERROR';
    if (this.now > transaction.validUntil.getTime()) return 'ERROR';
    this.sequence++;
    this.ledger++;
    const status = this.failNext ? 'FAILED' : 'SUCCESS';
    this.failNext = false;
    if (status === 'SUCCESS') transaction.apply();
    this.results.set(hash, { status, ledger: this.ledger });
    return 'PENDING';
  }

  chain(): Chain {
    const prepare = async (legs: unknown) => {
      const refused = this.refuse();
      if (refused) throw new Refused(refused);
      const paid = legs as Leg[];
      if (paid.some(({ tipId }) => this.tips.has(tipId))) throw new Refused('DuplicateTip');
      const txHash = randomBytes(32).toString('hex');
      const validUntil = new Date(this.now + 60_000);
      const apply = () => {
        for (const { tipId, receiver, amount } of paid) {
          this.payments.push(tipId);
          this.tips.set(tipId, {
            ...{ receiver, amount, token: '', refundTo: null },
            expiresAt: new Date(this.now + 30 * 86_400_000),
            status: this.linked.has(receiver) ? 'Paid' : 'Held',
          });
        }
      };
      this.transactions.set(txHash, { sequence: this.sequence + 1, validUntil, apply });
      return { txHash, envelope: txHash, validUntil };
    };
    const fake: Partial<Chain> = {
      network,
      depositAddress: DEPOSIT,
      depositNonce: (id) => depositNonce(depositKey.rawSecretKey(), network.name, id),
      getToken: async () => this.limits,
      getHoldings: async () =>
        new Map(network.currencies.map(({ code }) => [code, { balance: 0n, isFrozen: false }])),
      tip: ((payer, nonce, receiver, _token, amount, refundTo) => {
        this.refundTo.push(refundTo);
        return [{ tipId: walletTipId(payer, nonce), receiver, amount }];
      }) as (...args: Parameters<Chain['tip']>) => unknown as Chain['tip'],
      prepareFromDeposit: prepare as unknown as Chain['prepareFromDeposit'],
      contractId: 'fake',
      pause: async () => {},
      prepare: prepare as unknown as Chain['prepare'],
      tipFromTab: ((_owner: string, _id: number, _token: string, legs: Leg[]) =>
        legs) as unknown as Chain['tipFromTab'],
      getTips: async (ids) =>
        new Map(ids.flatMap((id) => (this.tips.has(id) ? [[id, this.tips.get(id)!]] : []))),
      send: async (envelope) => {
        this.sent.push(envelope);
        const status = this.onSend(envelope) === 'accept' ? this.include(envelope) : 'PENDING';
        return { status, reason: null };
      },
      getTransaction: async (hash) => {
        const result = this.results.get(hash);
        if (result) return result;
        const closedAt = new Date(this.now);
        this.now += this.tick;
        return { status: 'NOT_FOUND', closedAt };
      },
      getTab: async () => this.tab,
      explainTokenRefusal: async () => 'LowBalance',
    };
    return fake as Chain;
  }
}

let nextComment = 1;

/** A repository, and Mina's Tab unless told otherwise. */
export async function seed(db: Db, withTab = true) {
  const { installationId, owner } = sampleRepo;
  await db
    .insert(installations)
    .values({ githubInstallationId: installationId, accountLogin: owner });
  const [repo] = await db
    .insert(repos)
    .values({ ...sampleRepo, isPrivate: false })
    .returning();
  if (withTab) await openTab(db);
  return repo!;
}

export const openTab = (db: Db) =>
  db.insert(tabs).values({
    ...{ network: 'testnet', githubId: people.mina.id, ownerAddress: 'mina-wallet' },
    ...{ currency: 'XLM', remaining: 10n ** 9n, liveUntilLedger: 10 ** 6 },
  });

/** Mina's comment, received and verified. Returns the ID of its first command. */
export async function comment(db: Db, repo: typeof repos.$inferSelect, body: string) {
  const id = nextComment++;
  const author = people.mina;
  await receiveComment(db, networks, repo, {
    id,
    body,
    author,
    threadNumber: samplePullRequest,
    writtenAt: new Date(),
  });
  const [command] = await db
    .select()
    .from(commands)
    .where(eq(commands.commentId, id))
    .orderBy(asc(commands.commandIndex));
  await verifyCommand(db, github, command!.id);
  return command!.id;
}

export const tipsOf = (db: Db, commandId: string) =>
  db.select().from(tips).where(eq(tips.commandId, commandId)).orderBy(asc(tips.receiverGithubId));
export const statesOf = async (db: Db, commandId: string) =>
  (await tipsOf(db, commandId)).map(({ state, errorCode }) => errorCode ?? state);
export const submissionsOf = async (db: Db) =>
  (await db.select().from(submissions).orderBy(asc(submissions.createdAt))).map(
    ({ status }) => status,
  );
