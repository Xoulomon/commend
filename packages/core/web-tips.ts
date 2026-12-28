/** Tips sent from the website, straight from someone's own wallet. */
import { randomBytes } from 'node:crypto';
import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { Refused, walletTipId } from './chain.ts';
import type { Db } from './db.ts';
import type { GitHub, Person, Thread } from './github.ts';
import { minimumTip } from './money.ts';
import { commands, repos, tips, users } from './schema.ts';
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

/** A public repository that has Commend installed. Without that we wouldn't hear when it becomes
 * private, so its name must not be shown. */
export const isPublic = and(eq(repos.isPrivate, false), isNotNull(repos.installationId));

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

export interface WalletTipRequest {
  thread: ThreadRef;
  /** GitHub login. */
  receiver: string;
  currency: string;
  amount: bigint;
  note: string | null;
  hidden: boolean;
  /** The Stellar account that pays, and gets it back if nobody claims it. */
  wallet: string;
}

/** Checks the receiver again, and prepares the one transaction the tipper has to sign. */
export async function createWalletTip(
  { db, chain }: Context,
  github: GitHub,
  tipper: typeof users.$inferSelect | null,
  request: WalletTipRequest,
) {
  const network = chain.network.name;
  const currency = chain.network.currencies.find(({ code }) => code === request.currency);
  if (!currency) throw new Refused('TokenNotAllowed');
  if (request.amount < minimumTip(currency.code)) throw new Refused('AmountInvalid');
  const found = await findThread(db, github, request.thread, tipper?.githubId ?? 0);
  if (!found) throw new Refused('NoSuchThread');
  const wanted = request.receiver.toLowerCase();
  const match = found.eligible.find(({ person }) => person.login.toLowerCase() === wanted);
  if (!match) throw new Refused('NotAContributor');
  const { person, reason } = match;

  const { wallet, amount } = request;
  const nonce = randomBytes(32).toString('hex');
  const operation = chain.tip(wallet, nonce, person.id, currency.token, amount);
  let prepared;
  try {
    prepared = await chain.prepareForWallet(wallet, operation);
  } catch (error) {
    if (!(error instanceof Refused) || error.code !== 'TokenRefused') throw error;
    // Unlike a Tab, this needs no approval, so what is missing is the money.
    throw new Refused('LowBalance');
  }

  return db.transaction(async (tx) => {
    const profile = { login: person.login, githubCreatedAt: person.createdAt };
    await tx
      .insert(users)
      .values({ githubId: person.id, ...profile })
      .onConflictDoUpdate({ target: users.githubId, set: profile });
    const [command] = await tx
      .insert(commands)
      .values({
        ...{ network, source: 'web' as const, repoId: found.repo.id },
        threadNumber: request.thread.number,
        ...{ target: `@${person.login}`, currency: currency.code, total: amount },
        note: request.note,
      })
      .returning();
    const submission = await savePrepared(tx, { chain }, 'wallet_tip', wallet, null, prepared);
    const [tip] = await tx
      .insert(tips)
      .values({
        ...{ network, commandId: command!.id, submissionId: submission.id },
        chainTipId: walletTipId(wallet, nonce),
        // What isn't stored can't leak.
        tipperUserId: request.hidden ? null : (tipper?.id ?? null),
        hidden: request.hidden,
        ...{ receiverGithubId: person.id, amount, reason, state: 'received' as const },
      })
      .returning();
    await transition(tx, tip!.id, 'received', 'verifying');
    await transition(tx, tip!.id, 'verifying', 'awaiting_signature', { detail: reason });
    return { tipId: tip!.id, submission };
  });
}
