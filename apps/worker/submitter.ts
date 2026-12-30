import { Refused, walletTipId, type Chain, type Prepared } from '@commend/core/chain';
import { withLock, type Db } from '@commend/core/db';
import { oldDepositNonce } from '@commend/core/ids';
import { enqueue } from '@commend/core/jobs';
import type { NetworkName } from '@commend/core/networks';
import {
  commands,
  depositRequests,
  deposits,
  submissions,
  tabs,
  tips,
  users,
} from '@commend/core/schema';
import { transition } from '@commend/core/states';
import { isOwnTab } from '@commend/core/tabs';
import { checkWalletTransaction } from '@commend/core/wallet-transactions';
import { and, asc, desc, eq, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import { applyTips, type Context } from '@commend/core/sync';

type Submission = typeof submissions.$inferSelect;
type Kind = 'tip' | 'refund' | 'claim' | 'extend';

/** While waiting, the same envelope is sent again after this many looks, in case it was dropped. */
const RESEND_EVERY = 8;

/** Step 1. Only one worker at a time uses a network's operator account, so sequence numbers never
 * clash. */
const withNetworkLock = <T>(db: Db, network: NetworkName, work: () => Promise<T>) =>
  withLock(db, `submit:${network}`, work);

/** Pays a command's tips in one transaction. PRD section 7, "Sending exactly once". */
export async function submitTips(context: Context, commandId: string): Promise<void> {
  const { db, chain } = context;
  const network = chain.network.name;
  await withNetworkLock(db, network, async () => {
    // An earlier transaction may have paid these tips already, or still be on its way.
    await settlePending(context);
    const waiting = await db
      .select()
      .from(tips)
      .where(
        and(eq(tips.network, network), eq(tips.commandId, commandId), eq(tips.state, 'submitting')),
      )
      .orderBy(desc(tips.amount), asc(tips.id));
    if (waiting.length === 0) return;

    const [command] = await db.select().from(commands).where(eq(commands.id, commandId));
    const isDeposit = command!.source === 'qr';
    let prepared: Prepared;
    try {
      prepared = isDeposit
        ? await prepareDeposit(context, command!.currency, waiting[0]!)
        : await prepareTips(context, commandId, waiting);
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      if (error.code === 'DuplicateTip') {
        const ids = waiting.map((tip) => tip.chainTipId!);
        const onChain = await chain.getTips(ids);
        return db.transaction((tx) => applyTips(tx, chain, onChain));
      }
      if (isDeposit) {
        // We hold this money, so the tip can't end here. The watcher queues it again.
        await db.update(tips).set({ errorCode: error.code }).where(eq(tips.commandId, commandId));
        throw error;
      }
      return db.transaction(async (tx) => {
        for (const tip of waiting) {
          await transition(tx, tip.id, 'submitting', 'failed', {
            errorCode: error.code,
            ...error.limits,
          });
        }
      });
    }

    const submission = await db.transaction(async (tx) => {
      const saved = await save(tx, network, 'tip', prepared);
      await tx
        .update(tips)
        .set({ submissionId: saved.id, errorCode: null })
        .where(and(eq(tips.commandId, commandId), eq(tips.state, 'submitting')));
      return saved;
    });
    if (!(await settle(context, submission))) throw new Error('The transaction did not go through');
  });
}

/** This Tab can't pay anything now, so another one may. */
const UNUSABLE = [
  ...['TabMissing', 'TabExpired', 'WrongSender', 'ApprovalMissing', 'LowBalance', 'BalanceFrozen'],
];
const OVER_LIMIT = ['AbovePerTipCap', 'AboveDailyCap', 'AboveBudget'];
/** Each costs a simulation, and strangers can open as many as they like. */
const MOST_TABS = 5;

/** Step 2: build, simulate and sign. The tipper may have several Tabs, some of them useless. */
async function prepareTips(
  context: Context,
  commandId: string,
  waiting: (typeof tips.$inferSelect)[],
): Promise<Prepared> {
  const rows = await context.db
    .select({ tab: tabs, tipper: users, command: commands, isOwn: isOwnTab })
    .from(commands)
    .innerJoin(users, eq(users.id, commands.tipperUserId))
    .innerJoin(
      tabs,
      and(
        eq(tabs.network, commands.network),
        eq(tabs.githubId, users.githubId),
        eq(tabs.currency, commands.currency),
      ),
    )
    .where(eq(commands.id, commandId))
    // Those known to be the tipper's, then open before closed, then the one with the most left.
    .orderBy(desc(isOwnTab), sql`${tabs.closedAt} is not null`, desc(tabs.remaining))
    .limit(MOST_TABS);
  let refused: Refused | null = null;
  for (const { tab, tipper, command, isOwn } of rows) {
    try {
      return await prepareFromTab(context, tab, tipper.githubId, command.currency, waiting);
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      // A limit that the tipper set is an answer. One that a stranger set is not.
      const isFinal = OVER_LIMIT.includes(error.code) ? isOwn : !UNUSABLE.includes(error.code);
      if (isFinal) throw error;
      refused ??= error;
    }
  }
  throw refused ?? new Refused('TabMissing');
}

async function prepareFromTab(
  { chain }: Context,
  tab: typeof tabs.$inferSelect,
  githubId: number,
  code: string,
  waiting: (typeof tips.$inferSelect)[],
): Promise<Prepared> {
  const currency = chain.network.currencies.find((each) => each.code === code);
  if (!currency) throw new Refused('TokenNotAllowed');
  const legs = waiting.map((tip) => ({
    tipId: tip.chainTipId!,
    receiver: tip.receiverGithubId,
    amount: tip.amount,
  }));
  try {
    return await chain.prepare(chain.tipFromTab(tab.ownerAddress, githubId, currency.token, legs));
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    const { code } = error;
    if (code === 'TokenRefused') {
      const total = waiting.reduce((sum, { amount }) => sum + amount, 0n);
      throw new Refused(await chain.explainTokenRefusal(tab.ownerAddress, currency, total));
    }
    if (!OVER_LIMIT.includes(code)) throw error;
    const current = await chain.getTab(tab.ownerAddress, currency.token);
    if (!current) throw error;
    const { perTipCap, dailyCap, spentToday, remaining } = current;
    if (code === 'AbovePerTipCap') throw new Refused(code, { errorLimit: perTipCap });
    if (code === 'AboveBudget') throw new Refused(code, { errorLeft: remaining });
    // A cap lowered during the day can be below what was already spent.
    const left = (dailyCap ?? 0n) - spentToday;
    throw new Refused(code, { errorLimit: dailyCap, errorLeft: left > 0n ? left : 0n });
  }
}

/** Step 2 for a QR tip: what arrived goes on to the contract, under an ID made from the payment. */
async function prepareDeposit(
  { db, chain }: Context,
  code: string,
  tip: typeof tips.$inferSelect,
): Promise<Prepared> {
  const { network, depositAddress } = chain;
  const [row] = await db
    .select()
    .from(deposits)
    .innerJoin(
      depositRequests,
      and(eq(depositRequests.network, deposits.network), eq(depositRequests.memo, deposits.memo)),
    )
    .where(eq(deposits.matchedTipId, tip.id));
  const { operationId } = row!.deposits;
  // The old kind only for a payment that was given its ID before the new kind existed.
  const nonce =
    depositAddress &&
    [chain.depositNonce(operationId), oldDepositNonce(network.name, operationId)].find(
      (each) => walletTipId(depositAddress, each) === tip.chainTipId,
    );
  if (!depositAddress || !nonce) {
    throw new Error('This server has another deposit account than the one that was paid');
  }
  const { token } = network.currencies.find((each) => each.code === code)!;
  // Only an address that someone typed, never the one that paid. An exchange might own that.
  const { refundAddress } = row!.deposit_requests;
  return chain.prepareFromDeposit(
    chain.tip(depositAddress, nonce, tip.receiverGithubId, token, tip.amount, refundAddress),
  );
}

/** Step 3: once this commits, a crash can no longer lose track of the transaction. */
async function save(
  db: Pick<Db, 'insert'>,
  network: NetworkName,
  kind: Kind,
  prepared: Prepared,
): Promise<Submission> {
  const [saved] = await db
    .insert(submissions)
    .values({ network, kind, ...prepared })
    .returning();
  return saved!;
}

/** Step 4, and the whole of a restart: sends the saved envelope until the ledger has it, or has
 * passed its time limit without it. False means it can never be applied, so a new one is safe. */
async function settle(context: Context, submission: Submission): Promise<boolean> {
  const { chain } = context;
  for (let poll = 0; ; poll++) {
    const result = await chain.getTransaction(submission.txHash);
    if (result.status !== 'NOT_FOUND') {
      return record(context, submission, result.status === 'SUCCESS', result.ledger);
    }
    if (result.closedAt > submission.validUntil) {
      // The RPC forgets a transaction after seven days. The tip itself is lasting proof.
      const known = await context.db.$count(tips, eq(tips.submissionId, submission.id));
      const onChain = known > 0 ? await tipsOf(context, submission) : new Map();
      return record(context, submission, onChain.size > 0, null);
    }
    if (poll % RESEND_EVERY === 0) {
      const { status } = await chain.send(submission.envelope);
      // Not a verdict: a node also answers ERROR when the transaction is already in the ledger.
      if (status === 'ERROR') console.warn(`${submission.txHash} was not accepted; still checking`);
    }
    await chain.pause();
  }
}

async function tipsOf({ db, chain }: Context, submission: Submission) {
  const rows = await db
    .select({ id: tips.chainTipId })
    .from(tips)
    .where(eq(tips.submissionId, submission.id));
  return chain.getTips(rows.map(({ id }) => id!));
}

/** Step 5: the result, the tips and any follow-up work, together. */
async function record(
  context: Context,
  submission: Submission,
  succeeded: boolean,
  ledger: number | null,
): Promise<boolean> {
  const { db, chain } = context;
  const isTip = submission.kind === 'tip';
  const onChain: Awaited<ReturnType<Chain['getTips']>> =
    isTip && succeeded ? await tipsOf(context, submission) : new Map();
  if (isTip && succeeded && onChain.size === 0) {
    throw new Error(`${submission.txHash} succeeded, but its tips can't be read yet`);
  }
  await db.transaction(async (tx) => {
    await tx
      .update(submissions)
      .set({ status: succeeded ? 'succeeded' : 'failed', ledger })
      .where(eq(submissions.id, submission.id));
    await applyTips(tx, chain, onChain);
    if (isTip && !succeeded) {
      // Its job may have given up while the outcome was unknown.
      const [tip] = await tx.select().from(tips).where(eq(tips.submissionId, submission.id));
      if (tip) await enqueue(tx, 'submit_tip', tip.network, { commandId: tip.commandId });
    }
  });
  return succeeded;
}

/** Call with the lock held. */
async function settlePending(context: Context): Promise<void> {
  const pending = await context.db
    .select()
    .from(submissions)
    .where(
      and(
        eq(submissions.network, context.chain.network.name),
        eq(submissions.status, 'pending'),
        // Those that wallets signed don't use the operator's sequence numbers, so nothing waits
        // for them.
        isNull(submissions.signer),
      ),
    )
    .orderBy(asc(submissions.createdAt));
  for (const submission of pending) await settle(context, submission);
}

/** Finishes whatever a stopped worker or website left behind. */
export async function resumeSubmissions(context: Context): Promise<void> {
  const network = context.chain.network.name;
  await withNetworkLock(context.db, network, () => settlePending(context));
  const fromWallets = await context.db
    .select()
    .from(submissions)
    .where(
      and(
        eq(submissions.network, network),
        eq(submissions.status, 'pending'),
        isNotNull(submissions.signer),
      ),
    );
  for (const submission of fromWallets) await checkWalletTransaction(context, submission);
}

/** Refunds and storage extensions, which are as safe to repeat as tips are. */
export async function submitOther(
  context: Context,
  kind: 'refund' | 'claim' | 'extend',
  prepare: () => Promise<Prepared | null>,
): Promise<boolean> {
  const network = context.chain.network.name;
  return withNetworkLock(context.db, network, async () => {
    await settlePending(context);
    const prepared = await prepare();
    if (!prepared) return false;
    return settle(context, await save(context.db, network, kind, prepared));
  });
}

/** After the last attempt. Tips whose transaction may still land are left for `resume_submissions`,
 * and those whose money we hold for `watch_deposits`. */
export async function giveUpOnTips({ db, chain }: Context, commandId: string): Promise<void> {
  await withNetworkLock(db, chain.network.name, () =>
    db.transaction(async (tx) => {
      const rows = await tx
        .select()
        .from(tips)
        .innerJoin(commands, eq(commands.id, tips.commandId))
        .leftJoin(submissions, eq(submissions.id, tips.submissionId))
        .where(
          and(
            eq(tips.commandId, commandId),
            eq(tips.state, 'submitting'),
            ne(commands.source, 'qr'),
          ),
        );
      if (rows.some((row) => row.submissions?.status === 'pending')) return;
      for (const { tips: tip } of rows) {
        await transition(tx, tip.id, 'submitting', 'failed', { errorCode: 'StellarUnavailable' });
      }
    }),
  );
}
