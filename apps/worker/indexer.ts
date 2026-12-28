import type { ChainEvent } from '@commend/core/chain';
import { chainEvents, cursors, tabs, tips, walletLinks } from '@commend/core/schema';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { syncFromLedger, type Context, type Touched } from '@commend/core/sync';

const PAGE = 100;
const nothing = (): Touched => ({ tipIds: new Set(), githubIds: new Set(), tabs: new Map() });

function touchTab(touched: Touched, owner: string, token: string) {
  touched.tabs.set(`${owner}:${token}`, { owner, token });
}

/** An event says which entries changed. What they hold now is read from the ledger, so replaying
 * old events can't bring back an old state. */
function touch(touched: Touched, { type, topics, fields }: ChainEvent) {
  const [first, second] = topics as string[];
  if (type.startsWith('tip_')) touched.tipIds.add(first!);
  if (type === 'tip_sent') touchTab(touched, second!, fields.token as string);
  if (type.startsWith('tab_')) touchTab(touched, first!, second!);
  if (type === 'wallet_linked' || type.startsWith('relink_')) touched.githubIds.add(Number(first));
}

/** Stores new contract events and applies them. With none stored it starts from the oldest event
 * the RPC still has, so deleting `chain_events` rebuilds it. */
export async function indexEvents(context: Context): Promise<void> {
  const { db, chain } = context;
  const network = chain.network.name;
  const stream = `events:${chain.contractId}`;
  const [saved] = await db
    .select()
    .from(cursors)
    .where(and(eq(cursors.network, network), eq(cursors.stream, stream)));
  const isEmpty = (await db.$count(chainEvents, eq(chainEvents.network, network))) === 0;

  let cursor = isEmpty ? null : (saved?.position ?? null);
  for (let more = true; more;) {
    const page = await chain.getEvents(cursor, PAGE);
    const touched = nothing();
    for (const event of page.events) touch(touched, event);
    await syncFromLedger(context, touched, async (tx) => {
      if (page.events.length > 0) {
        const rows = page.events.map(({ id, ledger, type, ...data }) => ({
          ...{ network, eventId: id, ledger, type },
          data,
        }));
        await tx.insert(chainEvents).values(rows).onConflictDoNothing();
      }
      await tx
        .insert(cursors)
        .values({ network, stream, position: page.cursor })
        .onConflictDoUpdate({
          target: [cursors.network, cursors.stream],
          set: { position: page.cursor },
        });
    });
    cursor = page.cursor;
    more = page.more || page.events.length === PAGE;
  }
}

/** Compares everything unfinished with the ledger, in case an event was missed or aged out. */
export async function reconcile(context: Context): Promise<void> {
  const { db, chain } = context;
  const network = chain.network.name;
  const touched = nothing();
  const [openTips, links, openTabs] = await Promise.all([
    db
      .select({ id: tips.chainTipId })
      .from(tips)
      .where(and(eq(tips.network, network), inArray(tips.state, ['submitting', 'held']))),
    db.select().from(walletLinks).where(eq(walletLinks.network, network)),
    db
      .select()
      .from(tabs)
      .where(and(eq(tabs.network, network), isNull(tabs.closedAt))),
  ]);
  for (const { id } of openTips) if (id) touched.tipIds.add(id);
  for (const { githubId } of links) touched.githubIds.add(githubId);
  for (const { ownerAddress, currency } of openTabs) {
    const token = chain.network.currencies.find(({ code }) => code === currency)?.token;
    if (token) touchTab(touched, ownerAddress, token);
  }
  await syncFromLedger(context, touched);
}
