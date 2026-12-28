import type { NetworkName } from './networks.ts';

/** Every currency here has 7 decimals. Amounts are base units, never floating point. */
const DECIMALS = 7;
export const UNIT = 10n ** BigInt(DECIMALS);

/** The smallest tip or team share, from PRD section 6. The contract enforces it. */
export const minimumTip = (currency: string) => (currency === 'XLM' ? UNIT / 10n : UNIT / 100n);

/** What the admin sets in the contract, from the table in PRD section 6. */
export function contractLimits(network: NetworkName, currency: string) {
  const [maxTip, escrowCap] =
    network === 'testnet' ? [1_000n, 100_000n] : currency === 'XLM' ? [100n, 1_000n] : [25n, 250n];
  return { minTip: minimumTip(currency), maxTip: maxTip * UNIT, escrowCap: escrowCap * UNIT };
}

export type Amount = { ok: true; units: bigint } | { ok: false; error: 'BadAmount' | 'TooPrecise' };

/** Reads a plain positive decimal such as "5" or "0.25". Twelve whole digits exceed any supply. */
export function parseAmount(text: string): Amount {
  const match = /^(\d{1,12})(?:\.(\d+))?$/.exec(text);
  if (!match) return { ok: false, error: 'BadAmount' };
  const [, whole = '', fraction = ''] = match;
  if (fraction.length > DECIMALS) return { ok: false, error: 'TooPrecise' };
  const units = BigInt(whole + fraction.padEnd(DECIMALS, '0'));
  return units > 0n ? { ok: true, units } : { ok: false, error: 'BadAmount' };
}

export function formatAmount(units: bigint): string {
  const digits = (units < 0n ? -units : units).toString().padStart(DECIMALS + 1, '0');
  const fraction = digits.slice(-DECIMALS).replace(/0+$/, '');
  const whole = digits.slice(0, -DECIMALS);
  return `${units < 0n ? '-' : ''}${whole}${fraction && `.${fraction}`}`;
}

/** Equal shares, rounded down. What is left over goes to the first person. */
export function splitAmount(total: bigint, people: number): bigint[] {
  const share = total / BigInt(people);
  const shares = Array<bigint>(people).fill(share);
  shares[0] = total - share * BigInt(people - 1);
  return shares;
}
