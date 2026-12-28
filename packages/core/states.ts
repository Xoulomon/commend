import { and, eq } from 'drizzle-orm';
import type { Db, Tx } from './db.ts';
import { announce } from './jobs.ts';
import { commands, depositRequests, tipEvents, tips, type tipState } from './schema.ts';

export type TipState = (typeof tipState.enumValues)[number];

/** PRD section 7. A state with no way out is final. */
const NEXT: Record<TipState, TipState[]> = {
  received: ['verifying'],
  verifying: [
    ...(['awaiting_tab', 'awaiting_merge', 'awaiting_signature', 'awaiting_deposit'] as const),
    ...(['submitting', 'rejected'] as const),
  ],
  awaiting_tab: ['submitting', 'cancelled'],
  awaiting_merge: ['submitting', 'cancelled'],
  awaiting_signature: ['submitting', 'cancelled'],
  awaiting_deposit: ['submitting', 'cancelled'],
  submitting: ['held', 'paid', 'failed'],
  held: ['paid', 'refunded'],
  paid: [],
  refunded: [],
  failed: [],
  rejected: [],
  // Only for a late QR deposit, which `transition` checks.
  cancelled: ['submitting'],
};

/** Passed through quickly, with nothing to tell anyone yet. */
const SILENT: TipState[] = ['received', 'verifying', 'submitting'];

export const canMove = (from: TipState, to: TipState) => NEXT[from].includes(to);

/** The only code that changes a tip's state. It throws, and writes nothing, unless the tip is in
 * `from` and may move to `to`. */
export async function transition(
  db: Db | Tx,
  tipId: string,
  from: TipState,
  to: TipState,
  change: {
    detail?: string;
    errorCode?: string;
    errorLimit?: bigint | null;
    errorLeft?: bigint | null;
    expiresAt?: Date;
  } = {},
): Promise<void> {
  const { detail, ...columns } = change;
  if (!canMove(from, to)) throw new Error(`A tip can't go from ${from} to ${to}`);
  await db.transaction(async (tx) => {
    if (from === 'cancelled') {
      const deposits = await tx.$count(depositRequests, eq(depositRequests.tipId, tipId));
      if (deposits === 0) throw new Error('Only a QR tip can continue after it was cancelled');
    }
    const moved = await tx
      .update(tips)
      .set({ state: to, ...columns })
      .where(and(eq(tips.id, tipId), eq(tips.state, from)))
      .returning({ commandId: tips.commandId });
    if (moved.length === 0) throw new Error(`Tip ${tipId} is not ${from}`);
    await tx
      .insert(tipEvents)
      .values({ tipId, fromState: from, toState: to, detail: detail ?? change.errorCode });
    if (SILENT.includes(to)) return;
    const [command] = await tx.select().from(commands).where(eq(commands.id, moved[0]!.commandId));
    if (command!.source === 'comment') await announce(tx, command!.id);
  });
}
