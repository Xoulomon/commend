/** What the browser extension can do: look at a thread, and post a `/tip` comment as its owner. It never
 * creates a tip. The signed webhook for that comment does, as for any other. */
import { Refused } from '@commend/core/chain';
import type { CurrencyView, ThreadView, TipPost } from '@commend/core/extension';
import { minimumTip, parseAmount } from '@commend/core/money';
import { parseCommands } from '@commend/core/parser';
import { showAmount } from '@commend/core/replies';
import {
  commands,
  extensionPosts,
  installations,
  repos,
  tabs,
  tips,
  type users,
} from '@commend/core/schema';
import { parseThreadUrl, type ThreadRef } from '@commend/core/web-tips';
import { and, count, eq, gt, isNull, sql } from 'drizzle-orm';
import { app, open, type Open } from './app.ts';
import { askGitHub, GitHubRefused, userToken } from './github-login.ts';
import { listTips, readTabs, type TabView } from './views.ts';

type User = typeof users.$inferSelect;
/** The same as the worker's limit on commands. */
const POSTS_PER_HOUR = 20;

/** Runs a request to GitHub as this person, and says what a refusal means to them. */
async function asUser<T>(user: User, path: string, body?: object): Promise<T> {
  const token = await userToken(user);
  if (!token) throw new Refused('SignInAgain');
  try {
    return await askGitHub<T>(token, path, body);
  } catch (error) {
    if (!(error instanceof GitHubRefused)) throw error;
    if (error.status === 401) throw new Refused('SignInAgain');
    if (error.status === 404) throw new Refused('NotInstalled');
    // A locked thread, a block, or too many comments.
    if (error.status < 500) throw new Refused('CommentRefused');
    throw error;
  }
}

/** The repository's settings here, once GitHub confirms that this person can see the thread. Whether
 * a private repository uses Commend is nobody else's business. */
async function openThread(user: User, repo: string, number: number) {
  const ref = parseThreadUrl(`github.com/${repo}/issues/${number}`);
  if (!ref) throw new Refused('NotInstalled');
  const [[row]] = await Promise.all([
    app()
      .db.select({ repo: repos })
      .from(repos)
      .innerJoin(installations, eq(installations.githubInstallationId, repos.installationId))
      .where(
        and(
          eq(sql`lower(${repos.owner})`, ref.owner.toLowerCase()),
          eq(sql`lower(${repos.name})`, ref.name.toLowerCase()),
          isNull(installations.suspendedAt),
        ),
      ),
    asUser(user, pathOf(ref)),
  ]);
  if (!row) throw new Refused('NotInstalled');
  return { ref, repo: row.repo };
}
const pathOf = ({ owner, name, number }: ThreadRef) => `/repos/${owner}/${name}/issues/${number}`;

/** Whether a tip in this currency would reach them at once, as the contract sees it. */
async function readArrival({ chain }: Open, githubId: number) {
  const wallet = await chain.getWallet(githubId);
  if (!wallet) return () => 'no_wallet' as const;
  if (wallet.relink) return () => 'changing_wallet' as const;
  const holdings = await chain.getHoldings(wallet.address);
  return (code: string) =>
    holdings?.get(code)?.isFrozen === false ? ('now' as const) : ('not_accepted' as const);
}

function viewCurrency(
  code: string,
  openTabs: TabView[],
  hadTab: boolean,
  arrival: CurrencyView['arrival'],
): CurrencyView {
  const base = { code, minimum: showAmount(minimumTip(code)), arrival };
  // The one that the worker would try first.
  const tab = openTabs.find(({ currency, isCutOff }) => currency === code && !isCutOff);
  if (!tab) {
    return { ...base, tab: hadTab ? 'closed' : 'none', left: null, isDaily: false, perTip: null };
  }
  const budget = units(tab.left);
  const today = tab.perDay === null ? null : units(tab.perDay) - units(tab.spentToday);
  const isDaily = today !== null && today < budget;
  const left = isDaily ? today : budget;
  return {
    ...{ ...base, tab: 'open', isDaily, perTip: tab.perTip },
    left: showAmount(left > 0n ? left : 0n),
  };
}
/** Reads back an amount that this server wrote, which may be zero. */
function units(amount: string): bigint {
  const parsed = parseAmount(amount);
  return parsed.ok ? parsed.units : 0n;
}

export async function viewThread(
  user: User,
  repoName: string,
  number: number,
  receiver: string | null,
): Promise<ThreadView> {
  const { ref, repo } = await openThread(user, repoName, number);
  const running = open(repo.network);
  const { db, chain, github } = running;
  const person = receiver ? await github!.getPerson(repo, receiver) : null;
  if (receiver && !person) throw new Refused('NoSuchAccount');
  if (person && !person.isPerson) throw new Refused('NotAPerson');
  if (person?.id === user.githubId) throw new Refused('OwnTip');

  const [openTabs, known, arrival, latest] = await Promise.all([
    readTabs(running, user),
    db
      .select({ currency: tabs.currency })
      .from(tabs)
      .where(and(eq(tabs.network, chain.network.name), eq(tabs.githubId, user.githubId))),
    person ? readArrival(running, person.id) : null,
    listTips(
      db,
      and(
        eq(tips.network, chain.network.name),
        eq(commands.repoId, repo.id),
        eq(commands.threadNumber, ref.number),
      ),
      5,
    ),
  ]);
  const codes = chain.network.currencies
    .map(({ code }) => code)
    .filter(
      (code) => code === repo.defaultCurrency || openTabs.some((tab) => tab.currency === code),
    )
    .sort((a, b) => Number(b === repo.defaultCurrency) - Number(a === repo.defaultCurrency));
  return {
    ...{ network: chain.network.name, repo: `${repo.owner}/${repo.name}`, number: ref.number },
    receiver: person && {
      login: person.login,
      avatarUrl: `https://avatars.githubusercontent.com/u/${person.id}?s=80`,
    },
    currencies: codes.map((code) =>
      viewCurrency(
        code,
        openTabs,
        known.some(({ currency }) => currency === code),
        arrival?.(code) ?? null,
      ),
    ),
    tips: latest.map(({ view: { id, amount, currency, to, state } }) => ({
      ...{ id, amount, currency, to, state },
    })),
  };
}

/** Writes the comment, then reads it as the webhook will. Whatever a note contains, the result is the
 * one tip that was asked for, or nothing. */
export function writeCommand(
  { receiver, amount, currency, note }: Pick<TipPost, 'receiver' | 'amount' | 'currency' | 'note'>,
  currencies: string[],
): string {
  const line = `/tip @${receiver} ${amount} ${currency}${note && ` for ${note}`}`;
  const [command, ...more] = parseCommands(line, currencies);
  const wanted = parseAmount(amount);
  const isSame =
    command?.ok &&
    more.length === 0 &&
    wanted.ok &&
    command.target === `@${receiver.toLowerCase()}` &&
    command.amount === wanted.units &&
    command.currency === currency &&
    command.note === (note || null);
  if (!isSame) throw new Refused('Misread');
  return line;
}

/** Posts one comment for one press of Send, and returns its address. */
export async function postTip(user: User, post: TipPost): Promise<string> {
  const { db } = app();
  const { ref, repo } = await openThread(user, post.repo, post.number);
  const { chain } = open(repo.network);
  if (post.receiver.toLowerCase() === user.login.toLowerCase()) throw new Refused('OwnTip');
  const body = writeCommand(
    post,
    chain.network.currencies.map(({ code }) => code),
  );

  const key = and(eq(extensionPosts.userId, user.id), eq(extensionPosts.requestId, post.requestId));
  // Written first. If the answer is lost, the next press finds this and doesn't post again.
  const [added] = await db
    .insert(extensionPosts)
    .values({ userId: user.id, requestId: post.requestId })
    .onConflictDoNothing()
    .returning();
  if (!added) {
    const [earlier] = await db.select().from(extensionPosts).where(key);
    if (earlier?.commentUrl) return earlier.commentUrl;
    throw new Refused('Unconfirmed');
  }
  try {
    const [recent] = await db
      .select({ count: count() })
      .from(extensionPosts)
      .where(
        and(
          eq(extensionPosts.userId, user.id),
          gt(extensionPosts.createdAt, sql`now() - interval '1 hour'`),
        ),
      );
    // The panel named a network, and said whether the money is real.
    if (repo.network !== post.network) throw new Refused('NetworkChanged');
    if (recent!.count > POSTS_PER_HOUR) throw new Refused('RateLimited');
    const comment = await asUser<{ html_url: string }>(user, `${pathOf(ref)}/comments`, { body });
    await db.update(extensionPosts).set({ commentUrl: comment.html_url }).where(key);
    return comment.html_url;
  } catch (error) {
    if (error instanceof Refused) {
      // A clear no: nothing was posted, so they may try again.
      await db.delete(extensionPosts).where(key);
      throw error;
    }
    console.error('Posting a comment:', error instanceof Error ? error.message : error);
    throw new Refused('Unconfirmed');
  }
}
