/** What pages and endpoints show. Amounts leave the server as decimal strings, never as numbers. */
import { isCounted } from '@commend/core/boards';
import type { Currency, NetworkName } from '@commend/core/networks';
import { showAmount } from '@commend/core/replies';
import {
  chainEvents,
  commands,
  repos,
  submissions,
  tabs,
  tips,
  users,
  walletLinks,
} from '@commend/core/schema';
import type { TipState } from '@commend/core/states';
import { isOwnTab } from '@commend/core/tabs';
import { isPublic } from '@commend/core/web-tips';
import { aliasedTable, and, desc, eq, sql, type SQL } from 'drizzle-orm';
import type { Db } from '@commend/core/db';
import type { Open } from './app.ts';

type User = typeof users.$inferSelect;
type Tab = NonNullable<Awaited<ReturnType<Open['chain']['getTab']>>>;

export interface TabView {
  currency: string;
  owner: string;
  left: string;
  /** What was signed for. Null until the event that says so has been read. */
  budget: string | null;
  perTip: string | null;
  perDay: string | null;
  spentToday: string;
  endsAt: string;
  /** Someone cancelled the token approval outside Commend, so nothing can be sent. */
  isCutOff: boolean;
}

/** The budget of the signature that made this Tab what it is. */
async function budgetOf({ db, chain }: Open, owner: string, token: string, tab: Tab) {
  const [event] = await db
    .select({ data: chainEvents.data })
    .from(chainEvents)
    .where(
      and(
        eq(chainEvents.network, chain.network.name),
        eq(chainEvents.type, 'tab_set'),
        sql`${chainEvents.data}->'topics'->>0 = ${owner}`,
        sql`${chainEvents.data}->'topics'->>1 = ${token}`,
      ),
    )
    .orderBy(desc(chainEvents.eventId))
    .limit(1);
  const fields = (event?.data as { fields: Record<string, unknown> } | undefined)?.fields;
  const isSame =
    fields?.live_until_ledger === tab.liveUntilLedger &&
    (fields.per_tip_cap ?? null) === (tab.perTipCap?.toString() ?? null) &&
    (fields.daily_cap ?? null) === (tab.dailyCap?.toString() ?? null);
  return isSame ? BigInt(fields.budget as string) : null;
}

/** This person's open Tabs, read from the contract. Our copy only says which wallets to ask about. */
export async function readTabs(open: Open, user: User): Promise<TabView[]> {
  const { db, chain } = open;
  const known = await db
    .select()
    .from(tabs)
    .where(and(eq(tabs.network, chain.network.name), eq(tabs.githubId, user.githubId)))
    // As the worker tries them.
    .orderBy(desc(isOwnTab), desc(tabs.remaining));
  if (known.length === 0) return [];
  const pace = await chain.getPace();
  const views = await Promise.all(
    known.map(async ({ ownerAddress: owner, currency }): Promise<TabView | null> => {
      const token = chain.network.currencies.find(({ code }) => code === currency)?.token;
      const tab = token && (await chain.getTab(owner, token));
      if (!tab || tab.githubId !== user.githubId || tab.liveUntilLedger < pace.ledger) return null;
      const [allowance, budget] = await Promise.all([
        chain.allowance(owner, token),
        budgetOf(open, owner, token, tab),
      ]);
      const secondsLeft = (tab.liveUntilLedger - pace.ledger) * pace.secondsPerLedger;
      return {
        ...{ currency, owner, left: showAmount(tab.remaining) },
        budget: budget === null ? null : showAmount(budget),
        perTip: tab.perTipCap === null ? null : showAmount(tab.perTipCap),
        perDay: tab.dailyCap === null ? null : showAmount(tab.dailyCap),
        spentToday: showAmount(tab.spentToday),
        endsAt: new Date(pace.closedAt.getTime() + secondsLeft * 1000).toISOString(),
        isCutOff: allowance === 0n && tab.remaining > 0n,
      };
    }),
  );
  return views.filter((view) => view !== null);
}

export interface TipView {
  id: string;
  amount: string;
  currency: string;
  /** Null when the name is hidden, or a guest sent it without signing in. */
  from: string | null;
  isHidden: boolean;
  to: string;
  reason: string | null;
  note: string | null;
  /** Null when the repository must not be named. */
  thread: { label: string; url: string } | null;
  state: TipState;
  at: string;
  expiresAt: string | null;
  usd: string | null;
  txHash: string | null;
  /** Why it wasn't sent, as a code for `explain`. */
  problem: string | null;
  /** Paid by QR code. */
  isQr: boolean;
}

const GONE = 'Deleted user';

/** Tips as anyone may see them. A thread shows only while its repository is public and connected. */
export async function listTips(db: Db, where: SQL | undefined, limit = 50) {
  const receivers = aliasedTable(users, 'receivers');
  const rows = await db
    .select({
      tip: tips,
      command: commands,
      repo: { owner: repos.owner, name: repos.name },
      isPublic: sql<boolean>`${isPublic}`,
      tipper: { login: users.login, deletedAt: users.deletedAt },
      receiver: { login: receivers.login },
      txHash: submissions.txHash,
    })
    .from(tips)
    .innerJoin(commands, eq(commands.id, tips.commandId))
    .innerJoin(repos, eq(repos.id, commands.repoId))
    .leftJoin(users, eq(users.id, tips.tipperUserId))
    .leftJoin(
      receivers,
      and(eq(receivers.githubId, tips.receiverGithubId), eq(tips.receiverDeleted, false)),
    )
    .leftJoin(submissions, eq(submissions.id, tips.submissionId))
    .where(where)
    .orderBy(desc(tips.createdAt), desc(tips.amount), tips.receiverGithubId)
    .limit(limit);
  return rows.map(({ tip, command, repo, isPublic: isShown, tipper, receiver, txHash }) => {
    const label = `${repo.owner}/${repo.name}#${command.threadNumber}`;
    const cents = tip.usdCents;
    const view: TipView = {
      ...{ id: tip.id, amount: showAmount(tip.amount), currency: command.currency },
      from: tipper && (tipper.deletedAt ? GONE : tipper.login),
      isHidden: tip.hidden,
      to: receiver?.login ?? GONE,
      ...{ reason: tip.reason, note: isShown ? command.note : null, state: tip.state },
      thread: isShown
        ? {
            label,
            url: `https://github.com/${repo.owner}/${repo.name}/issues/${command.threadNumber}`,
          }
        : null,
      at: tip.createdAt.toISOString(),
      expiresAt: tip.expiresAt?.toISOString() ?? null,
      usd: cents === null ? null : `${cents / 100n}.${`${cents % 100n}`.padStart(2, '0')}`,
      txHash,
      problem: tip.errorCode,
      isQr: command.source === 'qr',
    };
    return { view, tip, currency: command.currency };
  });
}

export interface ReceivingView {
  wallet: string | null;
  relink: { address: string; readyAt: string } | null;
  waiting: TipView[];
  /** Whether the linked wallet can take each currency. Null when its account doesn't exist. */
  accepts: Record<string, boolean> | null;
}

export async function readReceiving({ db, chain }: Open, user: User): Promise<ReceivingView> {
  const [wallet, held] = await Promise.all([
    chain.getWallet(user.githubId),
    listTips(
      db,
      and(
        eq(tips.network, chain.network.name),
        eq(tips.receiverGithubId, user.githubId),
        eq(tips.state, 'held'),
      ),
      100,
    ),
  ]);
  const holdings = wallet && (await chain.getHoldings(wallet.address));
  const accepts = ({ code }: Currency) => [code, holdings?.get(code)?.isFrozen === false];
  return {
    wallet: wallet?.address ?? null,
    relink: wallet?.relink
      ? { address: wallet.relink.address, readyAt: wallet.relink.readyAt.toISOString() }
      : null,
    waiting: held.map(({ view }) => view),
    accepts: holdings && Object.fromEntries(chain.network.currencies.map(accepts)),
  };
}

/** The newest tips that count, on everyone's threads or only those that also match `where`. */
export const latestTips = async (db: Db, network: NetworkName, limit = 5, where?: SQL) =>
  (await listTips(db, and(isCounted(network), where), limit)).map(({ view }) => view);

/** A repository that anyone may see. GitHub ignores case in names, and so does this. */
export async function findRepo(db: Db, owner: string, name: string) {
  const [repo] = await db
    .select()
    .from(repos)
    .where(
      and(
        eq(sql`lower(${repos.owner})`, owner.toLowerCase()),
        eq(sql`lower(${repos.name})`, name.toLowerCase()),
        isPublic,
      ),
    );
  return repo ?? null;
}

export const isLinked = (db: Db, network: NetworkName, githubId: number) =>
  db.$count(walletLinks, and(eq(walletLinks.network, network), eq(walletLinks.githubId, githubId)));
