import { describe, expect, test } from 'vitest';
import { formatAmount } from '../money.ts';
import { parseCommands } from '../parser.ts';

const CURRENCIES = ['XLM', 'USDC', 'EURC', 'USDT0'];

/** A short form: "@alice 5 USDC (note)", or the error. */
const read = (body: string) =>
  parseCommands(body, CURRENCIES).map((command) =>
    command.ok
      ? `${command.target} ${formatAmount(command.amount)} ${command.currency ?? 'default'}` +
        (command.note === null ? '' : ` (${command.note})`)
      : command.error,
  );

describe('every row of the table in PRD section 4', () => {
  test.each([
    ['/tip @alice 5 USDC', ['@alice 5 USDC']],
    ['/tip @alice 5', ['@alice 5 default']],
    ['/tip @alice 0.5 xlm for the docs fix', ['@alice 0.5 XLM (the docs fix)']],
    ['/TIP @Alice 5 usdc', ['@alice 5 USDC']],
    ['/tip team 30 USDC', ['team 30 USDC']],
    ['thanks! /tip @alice 5', []],
    ['> /tip @alice 5', []],
    ['/tip alice 5', ['NeedsAt']],
    ['/tip @alice', ['NeedsAmount']],
    ['/tip @alice -5', ['BadAmount']],
    ['/tip @alice 1e3', ['BadAmount']],
    ['/tip @alice 1,000', ['BadAmount']],
    ['/tip @alice 0.00000001 XLM', ['TooPrecise']],
    ['/tip @alice 5 DOGE', ['UnknownCurrency']],
    ['/tip @alice @bob 5', ['OnePersonOnly']],
  ])('%s', (body, expected) => expect(read(body)).toEqual(expected));
});

describe('grammar', () => {
  test.each([
    ['  /tip @alice 5', ['@alice 5 default']],
    ['\t/tip\t@alice\t5', []], // A tab makes a code block.
    ['Thanks!\n    /tip @alice 5', ['@alice 5 default']], // Inside a paragraph it doesn't.
    ['/tip @alice 5 for the fix', ['@alice 5 default (the fix)']],
    ['/tip @alice 5 USDC FOR `x` & @bob', ['@alice 5 USDC (`x` & @bob)']],
    ['/tip TEAM 1.5 eurc', ['team 1.5 EURC']],
    ['/tip @team 5', ['@team 5 default']],
    ['/tip @a-b_corp 5', ['@a-b_corp 5 default']],
    ['/tip', ['Unreadable']],
    ['/tip @ 5', ['Unreadable']],
    ['/tip @alice, 5', ['Unreadable']],
    ['/tip @alice 5 USDC please', ['Unreadable']],
    ['/tip @alice 5 USDC for', ['Unreadable']],
    ['/tip @alice 5 @bob', ['OnePersonOnly']],
    ['/tip @alice 0', ['BadAmount']],
    ['/tip @alice 5 on-merge', ['OnMergeUnsupported']],
    ['/tip @alice 5 USDC on-merge for the fix', ['OnMergeUnsupported']],
    ['/tips @alice 5', []],
    ['/tipping is nice', []],
    ['- /tip @alice 5', []],
    ['', []],
  ])('%j', (body, expected) => expect(read(body)).toEqual(expected));

  test('one command per line, in order, up to three', () => {
    const body = ['Great work!', '/tip @a 1', '', '/tip @b 2\r', 'and', '/tip c 3', '/tip @d 4'];
    expect(read(body.join('\n'))).toEqual(['@a 1 default', '@b 2 default', 'NeedsAt']);
  });

  test('a note is cut at 120 characters, without breaking an emoji', () => {
    const [command] = parseCommands(`/tip @a 1 for ${'🎾'.repeat(130)}`, CURRENCIES);
    expect(command).toMatchObject({ note: '🎾'.repeat(120) });
  });
});

describe('text that only shows a command is ignored', () => {
  test.each([
    ['a fence', '```\n/tip @alice 5\n```'],
    ['a fence with a language', '~~~sh\n/tip @alice 5\n~~~'],
    ['a fence that never closes', '```\n/tip @alice 5'],
    ['a longer fence around a shorter one', '````\n```\n/tip @alice 5\n```\n````'],
    ['an indented block', 'Like this:\n\n    /tip @alice 5'],
    ['inline code', '`/tip @alice 5`'],
    ['inline code over two lines', 'type `this\n/tip @alice 5` to tip'],
    ['a nested quote', '> > /tip @alice 5'],
    ['a quote that runs on, as GitHub shows it', '> earlier\n/tip @alice 5'],
    ['a fence inside a list', '1. Run:\n   ```\n   /tip @alice 5\n   ```'],
    ['an invisible comment', '<!--\n/tip @alice 5\n-->'],
  ])('%s', (_name, body) => expect(read(body)).toEqual([]));

  test.each([
    ['after a fence', '```\ncode\n```\n/tip @alice 5'],
    ['after a quote and a blank line', '> earlier\n\n/tip @alice 5'],
    ['after a stray backtick', 'a ` b\n\n/tip @alice 5'],
  ])('but a command %s counts', (_name, body) => expect(read(body)).toEqual(['@alice 5 default']));
});
