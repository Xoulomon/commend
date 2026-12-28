import type { Nodes } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { parseAmount } from './money.ts';

export type CommandError =
  | 'Unreadable'
  | 'NeedsAt'
  | 'NeedsAmount'
  | 'BadAmount'
  | 'TooPrecise'
  | 'UnknownCurrency'
  | 'OnePersonOnly'
  | 'OnMergeUnsupported';

export type ParsedCommand =
  | { ok: true; target: string; amount: bigint; currency: string | null; note: string | null }
  | { ok: false; error: CommandError };

/** The target of a team tip. A login never equals it, because logins are stored without the @. */
export const TEAM = 'team';
const MAX_COMMANDS = 3;
const MAX_NOTE = 120;

/** Finds the `/tip` commands in a comment. A null currency means the repository's default. */
export function parseCommands(body: string, currencies: string[]): ParsedCommand[] {
  const hidden = hiddenRanges(fromMarkdown(body));
  const commands: ParsedCommand[] = [];
  for (const { 0: line, index } of body.matchAll(/[^\r\n]+/g)) {
    const start = index + line.search(/\S/);
    if (!/^\s*\/tip(?=\s|$)/i.test(line)) continue;
    if (hidden.some(([from, to]) => start >= from && start < to)) continue;
    commands.push(parseLine(line.trim(), currencies));
    if (commands.length === MAX_COMMANDS) break;
  }
  return commands;
}

/** Code, quotes and HTML, which includes invisible comments left by issue templates. */
function hiddenRanges(node: Nodes): [number, number][] {
  if (['code', 'inlineCode', 'blockquote', 'html'].includes(node.type)) {
    return [[node.position!.start.offset!, node.position!.end.offset!]];
  }
  return 'children' in node ? node.children.flatMap(hiddenRanges) : [];
}

function parseLine(line: string, currencies: string[]): ParsedCommand {
  const fail = (error: CommandError): ParsedCommand => ({ ok: false, error });
  let rest = line.slice('/tip'.length).trim();
  const next = () => {
    const [word = ''] = rest.split(/\s/, 1);
    rest = rest.slice(word.length).trim();
    return word;
  };

  const who = next();
  if (!who) return fail('Unreadable');
  const isTeam = who.toLowerCase() === TEAM;
  if (!isTeam && !who.startsWith('@')) return fail('NeedsAt');
  const login = who.slice(1).toLowerCase();
  if (!isTeam && !/^[a-z\d][a-z\d_-]{0,38}$/.test(login)) return fail('Unreadable');

  const number = next();
  if (!number) return fail('NeedsAmount');
  if (number.startsWith('@')) return fail('OnePersonOnly');
  const amount = parseAmount(number);
  if (!amount.ok) return fail(amount.error);

  let word = next();
  let currency: string | null = null;
  if (word && !['for', 'on-merge'].includes(word.toLowerCase())) {
    currency = word.toUpperCase();
    if (word.startsWith('@')) return fail('OnePersonOnly');
    if (!currencies.includes(currency)) return fail('UnknownCurrency');
    word = next();
  }
  if (word.toLowerCase() === 'on-merge') return fail('OnMergeUnsupported');
  if (word && (word.toLowerCase() !== 'for' || !rest)) return fail('Unreadable');
  // Counted in characters rather than UTF-16 units, so an emoji is never cut in half.
  const note = word ? [...rest].slice(0, MAX_NOTE).join('') : null;
  return { ok: true, target: isTeam ? TEAM : `@${login}`, amount: amount.units, currency, note };
}
