import type { Chain, ChainTip } from './chain.ts';
import type { Db, Tx } from './db.ts';
import { enqueue } from './jobs.ts';
import { tabs, tips, walletLinks } from './schema.ts';
import { transition, type TipState } from './states.ts';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';

export interface Context {
  db: Db;
  chain: Chain;
}

/** The states a tip still has to pass through to match the ledger. */
function path(from: TipState, status: ChainTip['status']): TipState[] | null {
  const target = ({ Held: 'held', Paid: 'paid', Refunded: 'refunded' } as const)[status];
  if (from === target) return [];
  if (from === 'submitting') return target === 'refunded' ? ['held', 'refunded'] : [target];
  if (from === 'held' && target !== 'held') return [target];
  return null;
}

/** Brings tips to the state the ledger shows. This is the only way a tip becomes held, paid or
 * refunded, so none of those is ever said before the ledger confirms it. */
export async function applyTips(tx: Tx, chain: Chain, onChain: Map<string, ChainTip>) {
  if (onChain.size === 0) return;
  const rows = await tx
    .select()
    .from(tips)
    .where(and(eq(tips.network, chain.network.name), inArray(tips.chainTipId, [...onChain.keys()])))
    // The indexer and the submitter may both get here. A fixed order avoids a deadlock.
    .orderBy(asc(tips.id))
    .for('update');
  for (const tip of rows) {
    const actual = onChain.get(tip.chainTipId!)!;
    const steps = path(tip.state, actual.status);
    if (!steps || actual.receiver !== tip.receiverGithubId || actual.amount !== tip.amount) {
      console.error(
        `Tip ${tip.id} is ${tip.state} here but doesn't match ${actual.status} on-chain`,
      );
      continue;
    }
    let from = tip.state;
    for (const to of steps) {
      await transition(tx, tip.id, from, to, { expiresAt: actual.expiresAt });
      from = to;
    }
    if (tip.state === 'submitting') {
      await enqueue(tx, 'price_tip', tip.network, { tipId: tip.id });
    }
  }
}

/** Entries that may have changed on-chain. */
export interface Touched {
  tipIds: Set<string>;
  githubIds: Set<number>;
  /** Keyed by owner and token. */
  tabs: Map<string, { owner: string; token: string }>;
}

/** Copies the current on-chain value of each touched entry. `write` shares the transaction, so an
 * indexer cursor can't move past an event whose effect was lost. */
export async function syncFromLedger(
  { db, chain }: Context,
  touched: Touched,
  write: (tx: Tx) => Promise<unknown> = async () => {},
): Promise<void> {
  const network = chain.network.name;
  const onChain = await chain.getTips([...touched.tipIds]);
  const wallets = await Promise.all(
    [...touched.githubIds].map(async (id) => ({ id, wallet: await chain.getWallet(id) })),
  );
  const changedTabs = await Promise.all(
    [...touched.tabs.values()].map(async ({ owner, token }) => ({
      owner,
      token,
      tab: await chain.getTab(owner, token),
    })),
  );
  await db.transaction(async (tx) => {
    await write(tx);
    await applyTips(tx, chain, onChain);
    for (const { id, wallet } of wallets) {
      if (!wallet) continue;
      const values = {
        address: wallet.address,
        relinkAddress: wallet.relink?.address ?? null,
        relinkReadyAt: wallet.relink?.readyAt ?? null,
      };
      await tx
        .insert(walletLinks)
        .values({ network, githubId: id, ...values })
        .onConflictDoUpdate({ target: [walletLinks.network, walletLinks.githubId], set: values });
    }
    for (const { owner, token, tab } of changedTabs) {
      const currency = chain.network.currencies.find((listed) => listed.token === token)?.code;
      if (!currency) continue;
      // A Tab may name any 64-bit number. Past this one it is nobody's GitHub ID, and can't be stored.
      if (!tab || !Number.isSafeInteger(tab.githubId)) {
        await tx
          .update(tabs)
          .set({ closedAt: sql`now()` })
          .where(
            and(
              eq(tabs.network, network),
              eq(tabs.ownerAddress, owner),
              eq(tabs.currency, currency),
              isNull(tabs.closedAt),
            ),
          );
        continue;
      }
      const { githubId, remaining, perTipCap, dailyCap, liveUntilLedger } = tab;
      const limits = { remaining, perTipCap, dailyCap, liveUntilLedger };
      const values = { githubId, ...limits, closedAt: null };
      await tx
        .insert(tabs)
        .values({ network, ownerAddress: owner, currency, ...values })
        .onConflictDoUpdate({
          target: [tabs.network, tabs.ownerAddress, tabs.currency],
          set: values,
        });
    }
  });
}
