import type { Board, BoardRow, Sort } from '@commend/core/boards';
import { day, onBoard } from './format.ts';

export interface Figure {
  sort: Sort;
  label: string;
  text: string;
}

/** The four figures of a line, as the board writes them. */
export function figuresOf(line: BoardRow, board: Board, currency = ''): Figure[] {
  const people = board === 'given' ? ['person tipped', 'people tipped'] : ['tipper', 'tippers'];
  const value = line.value && onBoard(line.value);
  return [
    { sort: 'tippers', label: people[line.tippers === 1 ? 0 : 1]!, text: `${line.tippers}` },
    {
      sort: 'value',
      label: currency || 'value',
      text: value ? (currency ? value : `$${value}`) : '–',
    },
    { sort: 'tips', label: line.tips === 1 ? 'tip' : 'tips', text: `${line.tips}` },
    { sort: 'latest', label: 'latest', text: line.latest ? day(line.latest) : '–' },
  ];
}

/** What the board calls its columns. */
export const headingsOf = (board: Board, currency = ''): Record<Sort, string> => ({
  tippers: board === 'given' ? 'People tipped' : 'Tippers',
  value: currency || 'Value',
  tips: 'Tips',
  latest: 'Latest',
});
