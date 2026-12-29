/** Transactions that a person's wallet signs. The website prepares them, and accepts back only
 * those: otherwise it would be an open relay that spends the operator's money. */
import { and, count, eq, gt, inArray, isNotNull, or, sql, sum } from 'drizzle-orm';
import { Refused, type Prepared } from './chain.ts';
import { withLock, type Db } from './db.ts';
import { enqueue } from './jobs.ts';
import { UNIT } from './money.ts';
import type { Currency } from './networks.ts';
import { sponsorships, submissions, tips } from './schema.ts';
import { transition } from './states.ts';
import { applyTips, syncFromLedger, type Context } from './sync.ts';

type Submission = typeof submissions.$inferSelect;

/** What the operator adds once the wallet has signed. It pays the fee for anything a person needs
 * to receive money, because a new wallet holds no XLM. */
const OPERATOR_PART = {
  open_tab: 'none',
  set_limits: 'none',
  close_tab: 'none',
  wallet_tip: 'none',
  trustline: 'none',
  link_wallet: 'pays',
  change_wallet: 'pays',
  request_relink: 'pays',
  cancel_relink: 'pays',
  finish_relink: 'pays',
  sponsor: 'signs',
} as const;
export type WalletKind = keyof typeof OPERATOR_PART;

const PAID_KINDS = Object.entries(OPERATOR_PART).flatMap(([kind, part]) =>
  part === 'pays' ? [kind] : [],
);
/** After these the wallet can be paid. */
const LINKS: string[] = ['link_wallet', 'change_wallet', 'cancel_relink', 'finish_relink'];
const TABS: string[] = ['open_tab', 'set_limits', 'close_tab'];
const PAID_FEES_PER_DAY = 10;

/** An account's own reserve is two of these, and each trustline is one more. */
const RESERVE = UNIT / 2n;
const reserveFor = (isNew: boolean, lines: number) => RESERVE * BigInt((isNew ? 2 : 0) + lines);

/** Remembers what was prepared, so that it can be recognised when it comes back signed. */
export async function savePrepared(
  db: Pick<Db, 'insert'>,
  { chain }: Pick<Context, 'chain'>,
  kind: WalletKind,
  signer: string,
  githubId: number | null,
  prepared: Prepared,
): Promise<Submission> {
  const [saved] = await db
    .insert(submissions)
    .values({
      ...{ network: chain.network.name, kind, signer, githubId, status: 'prepared' as const },
      ...prepared,
    })
    // Cancelling and asking again in the same moment gives the very same transaction.
    .onConflictDoUpdate({
      target: [submissions.network, submissions.txHash],
      set: { validUntil: prepared.validUntil },
      setWhere: eq(submissions.status, 'prepared'),
    })
    .returning();
  if (!saved) throw new Refused('AlreadySent');
  return saved;
}

/** The operator's money is limited per person, so nobody can drain it by asking again and again. */
export async function checkPaidFees(
  { db, chain }: { db: Pick<Db, 'select'>; chain: Context['chain'] },
  githubId: number,
): Promise<void> {
  const [today] = await db
    .select({ count: count() })
    .from(submissions)
    .where(
      and(
        eq(submissions.network, chain.network.name),
        eq(submissions.githubId, githubId),
        inArray(submissions.kind, PAID_KINDS),
        // One that failed on the ledger cost its fee too.
        or(inArray(submissions.status, ['pending', 'succeeded']), isNotNull(submissions.ledger)),
        gt(submissions.createdAt, sql`now() - interval '1 day'`),
      ),
    );
  if (today!.count >= PAID_FEES_PER_DAY) throw new Refused('TooManyChanges');
}

/** Why this person can't be sponsored now, or null if they can. PRD section 6: one per person, a
 * waiting tip, and a daily limit. */
async function whyNotSponsored(
  db: Pick<Db, 'select' | '$count'>,
  network: Submission['network'],
  githubId: number,
  reserve: bigint,
  dailyLimit: bigint,
): Promise<string | null> {
  const own = and(eq(sponsorships.network, network), eq(sponsorships.githubId, githubId));
  if ((await db.$count(sponsorships, own)) > 0) return 'AlreadySponsored';
  const waiting = and(
    eq(tips.network, network),
    eq(tips.receiverGithubId, githubId),
    eq(tips.state, 'held'),
  );
  if ((await db.$count(tips, waiting)) === 0) return 'NothingWaiting';
  const [today] = await db
    .select({ total: sum(sponsorships.reserve) })
    .from(sponsorships)
    .where(
      and(
        eq(sponsorships.network, network),
        gt(sponsorships.createdAt, sql`now() - interval '1 day'`),
      ),
    );
  return BigInt(today!.total ?? 0) + reserve > dailyLimit ? 'SponsorLimit' : null;
}

export async function prepareSponsorship(
  { db, chain }: Context,
  githubId: number,
  wallet: string,
  currencies: Currency[],
  dailyLimit: bigint,
): Promise<Submission> {
  const holdings = await chain.getHoldings(wallet);
  const missing = currencies.filter(({ code }) => !holdings?.get(code));
  if (holdings && missing.length === 0) throw new Refused('NothingToSetUp');
  const reserve = reserveFor(holdings === null, missing.length);
  const refused = await whyNotSponsored(db, chain.network.name, githubId, reserve, dailyLimit);
  if (refused) throw new Refused(refused);
  const prepared = await chain.prepareSponsorship(wallet, missing);
  return savePrepared(db, { chain }, 'sponsor', wallet, githubId, prepared);
}

/** Takes back a transaction with a wallet's signature. Commits to sending it before it is sent, so
 * that a crash can't lose track of it. Sending the same one twice is harmless. */
export async function acceptSigned(
  { db, chain }: Context,
  envelope: string,
  dailyLimit: bigint,
): Promise<Submission> {
  const network = chain.network.name;
  const txHash = chain.hashOf(envelope);
  const row = and(eq(submissions.network, network), eq(submissions.txHash, txHash ?? ''));
  const [known] = await db.select().from(submissions).where(row);
  if (!known?.signer) throw new Refused('NotPrepared');
  if (known.status !== 'prepared') return known;
  if (known.validUntil < new Date()) throw new Refused('TooLate');
  const kind = known.kind as WalletKind;
  const complete = chain.complete(known.envelope, envelope, known.signer, OPERATOR_PART[kind]);

  return db.transaction(async (tx) => {
    const [taken] = await tx.select().from(submissions).where(row).for('update');
    if (taken!.status !== 'prepared') return taken!;
    if (PAID_KINDS.includes(kind)) {
      // Again, because any number can be prepared before the first is sent. One at a time.
      const lock = `fees:${network}:${known.githubId}`;
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${lock}))`);
      await checkPaidFees({ db: tx, chain }, known.githubId!);
    }
    if (kind === 'sponsor') {
      // One at a time, so that two together can't pass the limit.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`sponsor:${network}`}))`);
      const { isNew, lines } = chain.readSponsorship(known.envelope);
      const reserve = reserveFor(isNew, lines);
      const refused = await whyNotSponsored(tx, network, known.githubId!, reserve, dailyLimit);
      if (refused) throw new Refused(refused);
      await tx.insert(sponsorships).values({
        ...{ network, githubId: known.githubId!, address: known.signer!, reserve },
        txHash: known.txHash,
      });
    }
    if (kind === 'wallet_tip') {
      const [tip] = await tx.select().from(tips).where(eq(tips.submissionId, known.id));
      await transition(tx, tip!.id, 'awaiting_signature', 'submitting');
    }
    const [saved] = await tx
      .update(submissions)
      .set({ status: 'pending', envelope: complete })
      .where(eq(submissions.id, known.id))
      .returning();
    return saved!;
  });
}

/** Looks once for a transaction that was sent, sends it again if it isn't there, and records the
 * outcome. A reason says why Stellar won't take it as things stand. */
export async function checkWalletTransaction(
  context: Context,
  submission: Submission,
): Promise<{ status: Submission['status']; reason: string | null }> {
  if (submission.status !== 'pending') return { status: submission.status, reason: null };
  const { chain } = context;
  const result = await chain.getTransaction(submission.txHash);
  if (result.status !== 'NOT_FOUND') {
    const status = result.status === 'SUCCESS' ? 'succeeded' : 'failed';
    await record(context, submission, status, result.ledger);
    return { status, reason: null };
  }
  if (result.closedAt > submission.validUntil) {
    // After seven days the RPC forgets. For a tip the contract itself still knows.
    const isPaid = submission.kind === 'wallet_tip' && (await tipOf(context, submission)).size > 0;
    const status = isPaid ? 'succeeded' : 'failed';
    await record(context, submission, status, null);
    return { status, reason: null };
  }
  const { reason } = await chain.send(submission.envelope);
  return { status: 'pending', reason };
}

/** Sends an accepted transaction and waits a while for the ledger. If that isn't long enough, the
 * worker carries on. */
export async function sendAndWait(context: Context, submission: Submission, looks = 25) {
  const { db, chain } = context;
  const watch = async () => {
    let answer = await checkWalletTransaction(context, submission);
    for (let look = 1; answer.status === 'pending' && !answer.reason && look < looks; look++) {
      await chain.pause();
      answer = await checkWalletTransaction(context, submission);
    }
    return answer;
  };
  // A sponsorship comes from the operator's account, like the worker's own transactions.
  if (submission.kind !== 'sponsor') return watch();
  return withLock(db, `submit:${chain.network.name}`, watch);
}

async function tipOf({ db, chain }: Context, submission: Submission) {
  const rows = await db.select().from(tips).where(eq(tips.submissionId, submission.id));
  return chain.getTips(rows.map(({ chainTipId }) => chainTipId!));
}

async function record(
  context: Context,
  submission: Submission,
  status: 'succeeded' | 'failed',
  ledger: number | null,
): Promise<void> {
  const { db, chain } = context;
  const { kind, network, githubId } = submission;
  const succeeded = status === 'succeeded';
  const onChain =
    kind === 'wallet_tip' && succeeded
      ? await tipOf(context, submission)
      : new Map<string, never>();
  if (kind === 'wallet_tip' && succeeded && onChain.size === 0) {
    throw new Error(`${submission.txHash} succeeded, but its tip can't be read yet`);
  }
  await db.transaction(async (tx) => {
    // The website and the worker can both be watching. Whoever is second changes nothing.
    const changed = await tx
      .update(submissions)
      .set({ status, ledger })
      .where(and(eq(submissions.id, submission.id), eq(submissions.status, 'pending')))
      .returning();
    if (changed.length === 0) return;
    await applyTips(tx, chain, onChain);
    if (kind === 'wallet_tip' && !succeeded) {
      const [tip] = await tx.select().from(tips).where(eq(tips.submissionId, submission.id));
      await transition(tx, tip!.id, 'submitting', 'failed', { errorCode: 'NotOnLedger' });
    }
    if (kind === 'sponsor' && !succeeded) {
      // It was never used, so the person may try again.
      await tx.delete(sponsorships).where(eq(sponsorships.txHash, submission.txHash));
    }
    if (succeeded && githubId !== null && (LINKS.includes(kind) || kind === 'trustline')) {
      await enqueue(tx, 'claim_tips', network, { githubId: `${githubId}` });
    }
  });
  if (!succeeded || kind === 'wallet_tip') return;
  // Our copy, now rather than when the indexer next looks. Tips waiting for a Tab depend on it.
  const owner = submission.signer!;
  await syncFromLedger(context, {
    tipIds: new Set(),
    githubIds: new Set(LINKS.includes(kind) || kind === 'request_relink' ? [githubId!] : []),
    tabs: new Map(
      TABS.includes(kind)
        ? chain.network.currencies.map(({ token }) => [token, { owner, token }])
        : [],
    ),
  });
}
