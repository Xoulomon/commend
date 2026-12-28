import type { Db } from '@commend/core/db';
import { Refused } from '@commend/core/chain';
import { enqueue } from '@commend/core/jobs';
import { UNIT } from '@commend/core/money';
import type { NetworkName } from '@commend/core/networks';
import { commands, tabs, tips, users, walletLinks } from '@commend/core/schema';
import { transition } from '@commend/core/states';
import { and, eq, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import { submitOther } from './submitter.ts';
import { syncFromLedger, type Context } from '@commend/core/sync';

const HOUR_MS = 60 * 60 * 1000;
/** Oracle prices have 14 decimals and tips 7; a cent is a hundredth of a dollar. */
const PRICE_UNIT = 10n ** 14n;

/** The value in whole cents, rounded down. */
export const toCents = (amount: bigint, price: bigint) =>
  (amount * price * 100n) / (UNIT * PRICE_UNIT);

/** Records what a tip is worth now, for display. Payments never wait for this. */
export async function priceTip({ db, chain }: Context, tipId: string): Promise<void> {
  const [row] = await db
    .select()
    .from(tips)
    .innerJoin(commands, eq(commands.id, tips.commandId))
    .where(and(eq(tips.id, tipId), isNull(tips.usdCents)));
  if (!row) return;
  const follows = chain.network.currencies.find(({ code }) => code === row.commands.currency);
  if (!follows) throw new Error(`No price source for ${row.commands.currency}`);
  let price = PRICE_UNIT;
  if (follows.price !== 'usd') {
    const latest = await chain.getPrice(follows.price);
    if (!latest || Date.now() - latest.at.getTime() > HOUR_MS) {
      throw new Error(`The ${follows.price} price is missing or over an hour old`);
    }
    price = latest.price;
  }
  await db
    .update(tips)
    .set({ usdCents: toCents(row.tips.amount, price) })
    .where(eq(tips.id, tipId));
}

/** Continues tips whose tipper has opened a Tab, and cancels those that waited too long. */
export async function expireWaiting(db: Db, network: NetworkName): Promise<void> {
  const ready = await db
    .selectDistinct({ id: tips.id, commandId: tips.commandId })
    .from(tips)
    .innerJoin(commands, eq(commands.id, tips.commandId))
    .innerJoin(users, eq(users.id, commands.tipperUserId))
    .innerJoin(
      tabs,
      and(
        eq(tabs.network, tips.network),
        eq(tabs.githubId, users.githubId),
        eq(tabs.currency, commands.currency),
        isNull(tabs.closedAt),
      ),
    )
    .where(and(eq(tips.network, network), eq(tips.state, 'awaiting_tab')));
  if (ready.length > 0) {
    await db.transaction(async (tx) => {
      for (const { id, commandId } of ready) {
        await transition(tx, id, 'awaiting_tab', 'submitting', { detail: 'A Tab was opened' });
        await enqueue(tx, 'submit_tip', network, { commandId });
      }
    });
  }

  const waited = (
    state: 'awaiting_tab' | 'awaiting_signature' | 'awaiting_deposit',
    hours: number,
  ) =>
    and(eq(tips.state, state), lt(tips.createdAt, sql`now() - make_interval(hours => ${hours})`));
  const expired = await db
    .select()
    .from(tips)
    .where(
      and(
        eq(tips.network, network),
        or(
          waited('awaiting_tab', 24),
          waited('awaiting_signature', 1),
          waited('awaiting_deposit', 1),
        ),
      ),
    );
  // Together, or a Tab opened halfway through could still pay part of a team.
  await db.transaction(async (tx) => {
    for (const { id, state } of expired) {
      await transition(tx, id, state, 'cancelled', {
        errorCode: state === 'awaiting_deposit' ? 'NotPaid' : 'WaitedTooLong',
      });
    }
  });
}

/** The contract pays at most this many at once. */
const CLAIMS_AT_ONCE = 20;

/** Pays everything waiting for one person into their linked wallet. A claim is all or nothing, so
 * currencies the wallet can't take are left for later instead of holding up the rest. */
export async function claimTips(context: Context, githubId: number): Promise<void> {
  const { db, chain } = context;
  const wallet = await chain.getWallet(githubId);
  if (!wallet || wallet.relink) return;
  const holdings = await chain.getHoldings(wallet.address);
  const rows = await db
    .select({ id: tips.chainTipId, currency: commands.currency })
    .from(tips)
    .innerJoin(commands, eq(commands.id, tips.commandId))
    .where(
      and(
        eq(tips.network, chain.network.name),
        eq(tips.receiverGithubId, githubId),
        eq(tips.state, 'held'),
      ),
    );
  const payable = rows.filter(({ currency }) => holdings?.get(currency)?.isFrozen === false);
  const onChain = await chain.getTips(payable.map(({ id }) => id!));
  const held = [...onChain].filter(([, tip]) => tip.status === 'Held').map(([id]) => id);
  for (let from = 0; from < held.length; from += CLAIMS_AT_ONCE) {
    const batch = held.slice(from, from + CLAIMS_AT_ONCE);
    await submitOther(context, 'claim', () => chain.prepare(chain.claim(batch)));
  }
  // Now, instead of when the indexer next looks, because someone is watching the page.
  await syncFromLedger(context, {
    ...{ tipIds: new Set(payable.map(({ id }) => id!)), githubIds: new Set([githubId]) },
    tabs: new Map(),
  });
}

/** Returns expired tips to the address recorded on-chain. One without an address stays claimable. */
export async function refundExpired(context: Context): Promise<void> {
  const { db, chain } = context;
  const due = await db
    .select({ id: tips.chainTipId })
    .from(tips)
    .where(
      and(
        eq(tips.network, chain.network.name),
        eq(tips.state, 'held'),
        isNotNull(tips.chainTipId),
        lt(tips.expiresAt, sql`now()`),
      ),
    );
  const onChain = await chain.getTips(due.map(({ id }) => id!));
  for (const [id, tip] of onChain) {
    if (tip.status !== 'Held' || !tip.refundTo) continue;
    try {
      // The indexer moves the tip to refunded when it sees the event.
      await submitOther(context, 'refund', () => chain.prepare(chain.refund(id)));
    } catch (error) {
      // For example, the wallet dropped its trustline. The others must still be refunded.
      if (!(error instanceof Refused)) throw error;
      console.warn(`Refund of ${id}: ${error.message}`);
    }
  }
}

/** Keeps held tips and wallet links from being archived. */
export async function extendStorage(context: Context): Promise<void> {
  const { db, chain } = context;
  const network = chain.network.name;
  const held = await db
    .select({ id: tips.chainTipId })
    .from(tips)
    .where(and(eq(tips.network, network), eq(tips.state, 'held'), isNotNull(tips.chainTipId)));
  const links = await db.select().from(walletLinks).where(eq(walletLinks.network, network));
  const tipIds = held.map(({ id }) => id!);
  const githubIds = links.map(({ githubId }) => githubId);
  // Each round extends one batch, which then no longer counts as due.
  while (await submitOther(context, 'extend', () => chain.prepareExtension(tipIds, githubIds)));
}
