import { expect, test } from 'vitest';
import { formatAmount, parseAmount, splitAmount, UNIT } from '../money.ts';

test.each([
  ['5', 50_000_000n],
  ['0.5', 5_000_000n],
  ['0.0000001', 1n],
  ['3.3333334', 33_333_334n],
  ['007', 70_000_000n],
  ['999999999999.9999999', 9_999_999_999_999_999_999n],
])('%s is %s base units, and reads back the same', (text, units) => {
  expect(parseAmount(text)).toEqual({ ok: true, units });
  expect(parseAmount(formatAmount(units))).toEqual({ ok: true, units });
});

test.each(['', '0', '0.0', '-5', '+5', '1e3', '1,000', '.5', '5.', '1.2.3', '٥', '1000000000000'])(
  '"%s" is not a plain positive number',
  (text) => expect(parseAmount(text)).toEqual({ ok: false, error: 'BadAmount' }),
);

test('more than 7 decimals are refused, never rounded', () => {
  expect(parseAmount('0.00000001')).toEqual({ ok: false, error: 'TooPrecise' });
  expect(parseAmount('1.00000000')).toEqual({ ok: false, error: 'TooPrecise' });
});

test('amounts are shown without needless zeros', () => {
  expect([50_000_000n, 25_000_000n, 1n, 0n, -5_000_000n].map(formatAmount)).toEqual([
    ...['5', '2.5', '0.0000001', '0', '-0.5'],
  ]);
});

test('10 among three people is the example in the PRD', () => {
  expect(splitAmount(10n * UNIT, 3).map(formatAmount)).toEqual([
    ...['3.3333334', '3.3333333', '3.3333333'],
  ]);
});

test('shares always add up to the total and differ only for the first person', () => {
  for (const total of [1n, 7n, 99n, 100_000_001n, 2n ** 80n + 3n]) {
    for (let people = 1; people <= 10; people++) {
      const [first, ...others] = splitAmount(total, people);
      expect(others.reduce((sum, share) => sum + share, first!)).toBe(total);
      expect(new Set(others).size).toBeLessThanOrEqual(1);
      if (others.length) expect(first! - others[0]!).toBeLessThan(BigInt(people));
    }
  }
});
