import { receiveDeposit } from '@commend/core/deposits';
import { readPayments } from '@commend/core/horizon';
import { enqueue } from '@commend/core/jobs';
import { commands, cursors, tips } from '@commend/core/schema';
import type { Context } from '@commend/core/sync';
import { and, eq } from 'drizzle-orm';

/** Reads the deposit account's payments from where it stopped, however long ago that was. Without a
 * position it starts from the first one, and those it already has change nothing. */
export async function watchDeposits(context: Context, read = readPayments): Promise<void> {
  const { db, chain } = context;
  const { depositAddress: account } = chain;
  if (!account) return;
  const network = chain.network.name;
  const stream = `deposits:${account}`;
  const [saved] = await db
    .select()
    .from(cursors)
    .where(and(eq(cursors.network, network), eq(cursors.stream, stream)));
  let cursor = saved?.position ?? null;
  for (let more = true; more;) {
    const page = await read(chain.network, account, cursor);
    // The position moves only once the whole page is in, so a crash reads it again.
    for (const arrival of page.arrivals) await receiveDeposit(context, arrival);
    if (page.cursor && page.cursor !== cursor) {
      await db
        .insert(cursors)
        .values({ network, stream, position: page.cursor })
        .onConflictDoUpdate({
          target: [cursors.network, cursors.stream],
          set: { position: page.cursor },
        });
    }
    ({ cursor, more } = page);
  }

  // Anything the contract wouldn't take, or that failed too often, is tried again for as long as we
  // hold the money. A tip that has its job already doesn't get another.
  const unfinished = await db
    .select({ commandId: tips.commandId })
    .from(tips)
    .innerJoin(commands, eq(commands.id, tips.commandId))
    .where(and(eq(tips.network, network), eq(tips.state, 'submitting'), eq(commands.source, 'qr')));
  for (const { commandId } of unfinished) {
    await enqueue(db, 'submit_tip', network, { commandId });
  }
}
