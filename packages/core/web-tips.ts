/** Tips sent from the website: who may get one, and those paid straight from someone's own wallet. */
import { randomBytes } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { Refused, walletTipId } from './chain.ts';
import type { Db, Tx } from './db.ts';
import type { GitHub, Person, Thread } from './github.ts';
import { minimumTip } from './money.ts';
import type { NetworkName } from './networks.ts';
import { commands, installations, repos, tips, users } from './schema.ts';
import { transition } from './states.ts';
import type { Context } from './sync.ts';
import { verifyPerson } from './verifier.ts';
import { savePrepared } from './wallet-transactions.ts';

export interface ThreadRef {
  owner: string;
  name: string;
  number: number;
}
export interface Eligible {
  person: Person;
  reason: string;
}

/** Reads a GitHub link. Only its three parts are ever used, so the server never fetches an address
 * that someone typed. */
export function parseThreadUrl(text: string): ThreadRef | null {
  const match =
    /^(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z\d-]{1,39})\/([\w.-]{1,100})\/(?:issues|pull)\/(\d{1,9})(?:[/?#].*)?$/.exec(
      text.trim(),
    );
  return match && { owner: match[1]!, name: match[2]!, number: Number(match[3]) };
}

/** A public repository where Commend is installed and not suspended. Without that we wouldn't hear when it becomes
 * private, so its name must not be shown. */
export const isPublic = and(
  eq(repos.isPrivate, false),
  sql`exists (select from ${installations}
    where ${installations.githubInstallationId} = ${repos.installationId}
      and ${installations.suspendedAt} is null)`,
);

/** A public thread and everyone on it who can be tipped. Null when we can't see it. */
export async function findThread(db: Db, github: GitHub, ref: ThreadRef, tipperGithubId: number) {
  const [repo] = await db
    .select()
    .from(repos)
    .where(
      and(
        eq(sql`lower(${repos.owner})`, ref.owner.toLowerCase()),
        eq(sql`lower(${repos.name})`, ref.name.toLowerCase()),
        isPublic,
      ),
    );
  const thread = repo && (await github.getThread(repo, ref.number));
  if (!thread) return null;
  return { repo, thread, eligible: findEligible(thread, tipperGithubId, ref.number) };
}

export function findEligible(thread: Thread, tipperGithubId: number, number: number): Eligible[] {
  const { author, reviewers, committers, commenters } = thread;
  const found = new Map<number, Eligible>();
  const now = new Date();
  for (const person of [author, ...reviewers, ...committers, ...commenters]) {
    if (!person || found.has(person.id)) continue;
    const verdict = verifyPerson(person, tipperGithubId, thread, number, now);
    if (verdict.ok) found.set(person.id, { person, reason: verdict.reason });
  }
  return [...found.values()];
}

export interface TipRequest {
  thread: ThreadRef;
  /** GitHub login. */
  receiver: string;
  currency: string;
  amount: bigint;
  note: string | null;
  hidden: boolean;
}

/** Checks the currency, the amount and the receiver again, whatever the page showed. */
export async function chooseReceiver(
  { db, chain }: Context,
  github: GitHub,
  tipper: typeof users.$inferSelect | null,
  request: TipRequest,
) {
  const currency = chain.network.currencies.find(({ code }) => code === request.currency);
  if (!currency) throw new Refused('TokenNotAllowed');
  if (request.amount < minimumTip(currency.code)) throw new Refused('AmountInvalid');
  const found = await findThread(db, github, request.thread, tipper?.githubId ?? 0);
  if (!found) throw new Refused('NoSuchThread');
  const wanted = request.receiver.toLowerCase();
  const match = found.eligible.find(({ person }) => person.login.toLowerCase() === wanted);
  if (!match) throw new Refused('NotAContributor');
  return { currency, repoId: found.repo.id, ...match };
}

/** Writes a checked tip, which still has to be paid for. */
export async function saveTip(
  tx: Tx,
  network: NetworkName,
  source: 'web' | 'qr',
  tipper: typeof users.$inferSelect | null,
  tip: Omit<TipRequest, 'receiver'> &
    Eligible & { repoId: string; submissionId?: string; chainTipId?: string },
) {
  const { person, reason, amount, currency, repoId, note, hidden } = tip;
  const profile = { login: person.login, githubCreatedAt: person.createdAt };
  await tx
    .insert(users)
    .values({ githubId: person.id, ...profile })
    .onConflictDoUpdate({ target: users.githubId, set: profile });
  const [command] = await tx
    .insert(commands)
    .values({
      ...{ network, source, repoId, threadNumber: tip.thread.number, currency, note },
      ...{ target: `@${person.login}`, total: amount },
    })
    .returning();
  const [saved] = await tx
    .insert(tips)
    .values({
      ...{ network, commandId: command!.id, submissionId: tip.submissionId },
      chainTipId: tip.chainTipId,
      // What isn't stored can't leak.
      tipperUserId: hidden ? null : (tipper?.id ?? null),
      ...{ hidden, receiverGithubId: person.id, amount, reason, state: 'received' as const },
    })
    .returning();
  await transition(tx, saved!.id, 'received', 'verifying');
  return saved!;
}

/** Prepares the one transaction the tipper has to sign. `wallet` is the Stellar account that pays,
 * and gets it back if nobody claims it. */
export async function createWalletTip(
  { db, chain }: Context,
  github: GitHub,
  tipper: typeof users.$inferSelect | null,
  request: TipRequest & { wallet: string },
) {
  const { currency, ...receiver } = await chooseReceiver({ db, chain }, github, tipper, request);
  const { wallet, amount } = request;
  const nonce = randomBytes(32).toString('hex');
  const { person, reason } = receiver;
  const operation = chain.tip(wallet, nonce, person.id, currency.token, amount, wallet);
  let prepared;
  try {
    prepared = await chain.prepareForWallet(wallet, operation);
  } catch (error) {
    if (!(error instanceof Refused) || error.code !== 'TokenRefused') throw error;
    // Unlike a Tab, this needs no approval, so what is missing is the money.
    throw new Refused('LowBalance');
  }
  return db.transaction(async (tx) => {
    const submission = await savePrepared(tx, { chain }, 'wallet_tip', wallet, null, prepared);
    const tip = await saveTip(tx, chain.network.name, 'web', tipper, {
      ...{ ...request, ...receiver, submissionId: submission.id },
      chainTipId: walletTipId(wallet, nonce),
    });
    await transition(tx, tip.id, 'verifying', 'awaiting_signature', { detail: reason });
    return { tipId: tip.id, submission };
  });
}
