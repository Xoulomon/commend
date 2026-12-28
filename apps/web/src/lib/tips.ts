import type { TipState } from '@commend/core/states';
import type { TipView } from './server/views.ts';

const WORDS: Partial<Record<TipState, string>> = {
  held: 'Waiting',
  paid: 'Paid',
  refunded: 'Returned',
  failed: 'Not sent',
  rejected: 'Not sent',
  cancelled: 'Not sent',
};
export const stateWord = (state: TipState): string => WORDS[state] ?? 'On its way';

export const sender = ({ from, isHidden }: Pick<TipView, 'from' | 'isHidden'>): string => {
  if (isHidden) return 'Anonymous';
  if (from === null) return 'A guest';
  return from === 'Deleted user' ? from : `@${from}`;
};

/** Nothing more will happen to these by themselves. */
export const isSettled = (state: TipState) =>
  ['held', 'paid', 'refunded', 'failed', 'rejected', 'cancelled'].includes(state);
