/** The board's address. Everything someone chose is in it, so a view can be shared. */
import type { Board, BoardFilter, Sort } from '@commend/core/boards';

/** What a page that shows boards or counted tips depends on. */
export const TIPS = 'app:tips';

export const BOARDS: Record<Board, string> = {
  repositories: 'Repositories',
  received: 'Received',
  given: 'Given',
  mine: 'My repos',
};
export const PERIODS = { '7d': '7 days', '30d': '30 days', all: 'All time' } as const;
export type Period = keyof typeof PERIODS;
const DAYS: Record<Period, number | null> = { '7d': 7, '30d': 30, all: null };
export const SORTS: Record<Sort, string> = {
  tippers: 'Tippers',
  value: 'Value',
  tips: 'Tips',
  latest: 'Latest',
};
export const STEP = 10;
const MOST = 100;

export interface Choice {
  board: Board;
  period: Period;
  sort: Sort;
  currency: string;
  owner: string;
  search: string;
  /** How many lines. */
  top: number;
}
const DEFAULTS: Choice = {
  ...{ board: 'repositories', period: '30d', sort: 'tippers' },
  ...{ currency: '', owner: '', search: '', top: STEP },
};

const pick = <T extends string>(value: string | null, choices: Record<T, unknown>, other: T): T =>
  value !== null && Object.hasOwn(choices, value) ? (value as T) : other;

/** Reads an address someone may have typed. Anything unknown falls back to the default. */
export function readChoice(params: URLSearchParams, currencies: string[]): Choice {
  const text = (name: string) => (params.get(name) ?? '').trim().slice(0, 100);
  const currency = text('currency').toUpperCase();
  const top = Math.trunc(Number(params.get('top')));
  return {
    board: pick(params.get('board'), BOARDS, DEFAULTS.board),
    period: pick(params.get('period'), PERIODS, DEFAULTS.period),
    sort: pick(params.get('sort'), SORTS, DEFAULTS.sort),
    currency: currencies.includes(currency) ? currency : '',
    ...{ owner: text('owner'), search: text('search') },
    top: top > STEP ? Math.min(top, MOST) : STEP,
  };
}

/** The query for a choice, without whatever is the default. */
export function queryOf(choice: Choice): string {
  const entries = Object.entries(choice).filter(
    ([name, value]) => value !== DEFAULTS[name as keyof Choice],
  );
  return `?${new URLSearchParams(entries.map(([name, value]) => [name, String(value)]))}`;
}

export const canShowMore = ({ top }: Choice) => top < MOST;

export const toFilter = ({
  board,
  period,
  sort,
  currency,
  owner,
  search,
}: Choice): BoardFilter => ({
  ...{ board, sort, days: DAYS[period] },
  ...{ currency: currency || null, owner: owner || null, search: search || null },
});
