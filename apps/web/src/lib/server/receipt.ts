import { showAmount } from '@commend/core/replies';
import { tips } from '@commend/core/schema';
import type { TipState } from '@commend/core/states';
import { and, eq } from 'drizzle-orm';
import type { Open } from './app.ts';
import { readPayment, stampOf, type PaymentView } from './payment.ts';
import { listTips, type TipView } from './views.ts';

export interface Receipt {
  tip: TipView;
  /** Everyone in the same team tip, this one included. */
  team: TipView[];
  chainTipId: string | null;
  contractId: string;
  /** What the contract says right now. Null when it has no such tip, undefined if it didn't answer. */
  onChain:
    { status: 'Held' | 'Paid' | 'Refunded'; amount: string; hasRefund: boolean } | null | undefined;
  /** The contract and our records tell different stories. */
  isBehind: boolean;
  receiverGithubId: number;
  /** How to pay it, while a QR tip still waits for that. */
  payment: PaymentView | null;
  /** Compared with the live stream, to know when to look again. */
  stamp: string;
}

const EXPECTED: Partial<Record<TipState, string>> = {
  ...{ held: 'Held', paid: 'Paid', refunded: 'Refunded' },
};
const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/;

export async function readReceipt(open: Open, id: string): Promise<Receipt | null> {
  const { db, chain } = open;
  if (!UUID.test(id)) return null;
  const network = eq(tips.network, chain.network.name);
  // Read first: if anything changes meanwhile, the page only looks once more.
  const stamp = await stampOf(db, and(network, eq(tips.id, id)));
  const [found] = await listTips(db, and(network, eq(tips.id, id)));
  if (!found || !stamp) return null;
  const { tip, view } = found;
  const team = await listTips(db, and(network, eq(tips.commandId, tip.commandId)));
  const { chainTipId } = tip;
  const base = {
    ...{ tip: view, team: team.map((each) => each.view), chainTipId },
    ...{ contractId: chain.contractId, receiverGithubId: tip.receiverGithubId },
    ...{ payment: await readPayment(open, tip), stamp },
  };
  if (!chainTipId) return { ...base, onChain: null, isBehind: false };
  try {
    const actual = (await chain.getTips([chainTipId])).get(chainTipId);
    return {
      ...base,
      onChain: actual
        ? {
            ...{ status: actual.status, amount: showAmount(actual.amount) },
            hasRefund: actual.refundTo !== null,
          }
        : null,
      isBehind: actual?.status !== EXPECTED[tip.state],
    };
  } catch (error) {
    console.warn('Receipt:', error instanceof Error ? error.message : error);
    return { ...base, onChain: undefined, isBehind: false };
  }
}
