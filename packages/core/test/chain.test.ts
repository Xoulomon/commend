import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Address, xdr } from '@stellar/stellar-sdk';
import { expect, test } from 'vitest';
import { refusal, Refused } from '../chain.ts';
import recorded from './refusals.json' with { type: 'json' };

const read = ({ error, events }: { error: string; events: string[] }) => ({
  error,
  events: events.map((event) => xdr.DiagnosticEvent.fromXdr(event, 'base64')),
});
/** In both recordings the last event comes from the tipjar. */
const tipjarIn = ({ events }: ReturnType<typeof read>) =>
  Address.contract(events.at(-1)!.event.contractId!.toBytes()).toString();

// Both simulations failed on testnet with the same words: "HostError: Error(Contract, #9)".
test('error 9 from the tipjar is the per-tip cap', () => {
  const simulation = read(recorded.byTipjar);
  expect(refusal(simulation, tipjarIn(simulation))).toMatchObject({ code: 'AbovePerTipCap' });
});

test('error 9 from the token is not', () => {
  const simulation = read(recorded.byToken);
  expect(simulation.error).toBe(recorded.byTipjar.error);
  expect(refusal(simulation, tipjarIn(simulation))).toMatchObject({ code: 'TokenRefused' });
});

test('any other failure may pass, so it is not a refusal', () => {
  const error = refusal({ error: 'HostError: Error(Budget, ExceededLimit)\n…', events: [] }, 'C');
  expect(error).not.toBeInstanceOf(Refused);
  expect(error.message).toContain('ExceededLimit');
});

test('the contract that the demo deploys is the one docs/PROOF.md describes', () => {
  const root = new URL('../../../', import.meta.url);
  const wasm = readFileSync(new URL('contracts/tipjar/tipjar.wasm', root));
  const hash = createHash('sha256').update(wasm).digest('hex');
  expect(readFileSync(new URL('docs/PROOF.md', root), 'utf8')).toContain(hash);
});
