import { expect, describe, test } from 'vitest';
import { UNIT } from '../money.ts';
import { cleanNote, showAmount, writeLine, type Line } from '../replies.ts';

const APP = 'https://commend.test';
const LIMITS = `${APP}/testnet/settings/sending`;
const CURRENCIES = ['XLM', 'USDC', 'EURC'];
const TESTNET = ' (testnet, no real value)';

type Tip = Line['tips'][number];
const tip = (receiver: string, amount: bigint, state: Tip['state'], change: Partial<Tip> = {}) => ({
  ...{ id: `id-${receiver}`, receiver, amount, state, errorCode: null },
  ...{ errorLimit: null, errorLeft: null, expiresAt: new Date('2027-01-27T09:00:00Z') },
  ...change,
});
const line = (tips: Tip[], command: Partial<Line['command']> = {}): Line => ({
  command: {
    ...{ network: 'testnet', target: '@tunde', currency: 'USDC', total: 5n * UNIT },
    ...{ note: null, errorCode: null },
    ...command,
  },
  ...{ tipper: 'mina', isRetrying: false, tips },
});
const write = (from: Line) => writeLine(from, APP, CURRENCIES);
const failed = (errorCode: string, change: Partial<Tip> = {}) =>
  write(line([tip('tunde', 5n * UNIT, 'failed', { errorCode, ...change })]));

describe('PRD section 10, bot wording', () => {
  test('paid', () => {
    const note = 'the careful review';
    expect(write(line([tip('tunde', 5n * UNIT, 'paid')], { note }))).toBe(
      `@mina tipped @tunde 5 USDC for "the careful review". Paid. [Receipt](${APP}/testnet/tip/id-tunde)${TESTNET}`,
    );
  });

  test('held', () => {
    expect(write(line([tip('tunde', 5n * UNIT, 'held')]))).toBe(
      `@mina tipped @tunde 5 USDC. @tunde, it's waiting for you: [claim it](${APP}/testnet/tip/id-tunde) before 27 Jan.${TESTNET}`,
    );
  });

  const team = { target: 'team', total: 10n * UNIT };
  const split = (...states: Tip['state'][]) => [
    tip('tunde', 33_333_334n, states[0]!),
    tip('ada', 33_333_333n, states[1]!),
    tip('kofi', 33_333_333n, states[2]!),
  ];
  const shares = '@mina split 10 USDC: @tunde 3.3333334, @ada 3.3333333, @kofi 3.3333333.';
  test('team', () => {
    expect(write(line(split('paid', 'paid', 'paid'), team))).toBe(
      `${shares} [Receipts](${APP}/testnet/tip/id-tunde)${TESTNET}`,
    );
  });
  test('team, with shares still to claim', () => {
    expect(write(line(split('paid', 'held', 'held'), team))).toBe(
      `${shares} @ada, @kofi, it's waiting for you: [claim it](${APP}/testnet/tip/id-ada) before 27 Jan. [Receipts](${APP}/testnet/tip/id-tunde)${TESTNET}`,
    );
  });

  test('testnet: only there does a line say the money has no value', () => {
    const paid = line([tip('tunde', 5n * UNIT, 'paid')]);
    expect(write(paid)).toContain(TESTNET);
    expect(write({ ...paid, command: { ...paid.command, network: 'mainnet' } })).toBe(
      `@mina tipped @tunde 5 USDC. Paid. [Receipt](${APP}/mainnet/tip/id-tunde)`,
    );
  });

  test('no Tab', () => {
    expect(write(line([tip('tunde', 5n * UNIT, 'awaiting_tab')]))).toBe(
      `@mina, open a Tab to send this tip: [set limits](${LIMITS}). We'll keep it for 24 hours.${TESTNET}`,
    );
  });

  test('not a contributor, without notifying them', () => {
    const errorCode = 'NotAContributor';
    expect(write(line([tip('bob', 5n * UNIT, 'rejected', { errorCode })]))).toBe(
      `@mina: @&#8203;bob hasn't contributed to this thread, so the tip wasn't sent.${TESTNET}`,
    );
  });

  test('per-tip cap', () => {
    expect(failed('AbovePerTipCap', { errorLimit: 10n * UNIT })).toBe(
      `@mina: That's over your limit of 10 USDC per tip. [Change limits](${LIMITS})${TESTNET}`,
    );
  });

  test('daily cap', () => {
    expect(failed('AboveDailyCap', { errorLimit: 30n * UNIT, errorLeft: 25_000_000n })).toBe(
      `@mina: That would pass your daily limit of 30 USDC. You have 2.50 left today. [Change limits](${LIMITS})${TESTNET}`,
    );
  });

  test('budget used', () => {
    expect(failed('AboveBudget', { errorLeft: 12_000_000n })).toBe(
      `@mina: Your Tab has 1.20 USDC left. [Change limits](${LIMITS})${TESTNET}`,
    );
  });

  test.each(['TabMissing', 'TabExpired', 'ApprovalMissing'])('revoked or expired: %s', (code) => {
    expect(failed(code)).toBe(`@mina: Your USDC Tab is closed. [Open a Tab](${LIMITS})${TESTNET}`);
  });

  test('low balance', () => {
    expect(failed('LowBalance')).toBe(
      `@mina: Your wallet doesn't hold enough USDC for this tip.${TESTNET}`,
    );
  });

  test('bad command', () => {
    expect(write(line([], { errorCode: 'Unreadable', target: null, total: null }))).toBe(
      `@mina: I couldn't read that. Try: \`/tip @name 5 USDC for the review\`${TESTNET}`,
    );
  });

  test('network trouble', () => {
    const sending = line([tip('tunde', 5n * UNIT, 'submitting')]);
    expect(write(sending)).toBeNull();
    expect(write({ ...sending, isRetrying: true })).toBe(
      `@mina: Stellar isn't responding. We'll keep trying; you won't be charged twice.${TESTNET}`,
    );
  });
});

test('a refund says where the money went', () => {
  expect(write(line([tip('tunde', 5n * UNIT, 'refunded')]))).toContain(
    "@mina tipped @tunde 5 USDC. It wasn't claimed in time, so the money went back to @mina.",
  );
});

test('every other refusal has its own sentence', () => {
  const codes = [
    ...['NeedsAt', 'NeedsAmount', 'BadAmount', 'TooPrecise', 'UnknownCurrency', 'OnePersonOnly'],
    ...['OnMergeUnsupported', 'NoSuchAccount', 'NotAPerson', 'AccountTooNew', 'OwnTip'],
    ...['NotAPullRequest', 'NoTeam', 'TeamTooLarge', 'RateLimited', 'BelowMinimum'],
    ...[
      'NetworkChanged',
      'GitHubUnavailable',
      'BalanceFrozen',
      'AboveMaxTip',
      'EscrowFull',
      'Paused',
    ],
    ...['StellarUnavailable', 'WaitedTooLong', 'SomethingNew'],
  ];
  const texts = codes.map((errorCode) => write(line([], { errorCode })));
  expect(new Set(texts).size).toBe(codes.length);
  expect(write(line([], { errorCode: 'UnknownCurrency' }))).toContain('XLM, USDC or EURC.');
  // Only the tipper may be notified by a refusal.
  for (const text of texts) {
    expect(text!.replace(/`[^`]*`/g, '').match(/@[a-z]+/g)).toEqual(['@mina']);
  }
});

test('amounts read like money', () => {
  expect([5n * UNIT, 25_000_000n, 1n, 2_500_000n].map(showAmount)).toEqual([
    ...['5', '2.50', '0.0000001', '0.25'],
  ]);
});

describe('notes', () => {
  test.each([
    ['the careful review', 'the careful review'],
    ["it's great, thanks", "it's great, thanks"],
    ['ping @torvalds and @org/team now', 'ping and now'],
    ['mail me@example.com', 'mail'],
    ['see https://evil.example/x or www.evil.example', 'see or'],
    ['[free](https://evil.example)', ''],
    ['[free](//evil.example) money', '\\[free\\]\\(//evil.example\\) money'],
    ['<img src=x> **bold** `code`', '\\<img src=x\\> \\*\\*bold\\*\\* \\`code\\`'],
    ['fixes #12, other/repo#3 and GH-4', 'fixes #&#8203;12, other/repo#&#8203;3 and GH-&#8203;4'],
    ['&#64;torvalds costs $5 and $6', '&amp;#&#8203;64;torvalds costs &#36;5 and &#36;6'],
    ['@\u200btorvalds \u202egnp', '@ torvalds gnp'],
    ['line\u0000break\u0007', 'line break'],
  ])('%j is written as %j', (note, expected) => {
    expect(cleanNote(note)).toBe(expected);
  });

  test('a note that is nothing but a link leaves no empty quotes', () => {
    const paid = line([tip('tunde', 5n * UNIT, 'paid')], { note: 'https://evil.example' });
    expect(write(paid)).toMatch(/^@mina tipped @tunde 5 USDC\. Paid\./);
  });
});
