import { Refused } from '@commend/core/chain';
import type { NetworkName } from '@commend/core/networks';
import { StrKey } from '@stellar/stellar-sdk';
import { isHttpError, json } from '@sveltejs/kit';
import { explain } from '../wording.ts';
import { open, type Open } from './app.ts';

export const refuse = (status: number, code: string, message: string) =>
  json({ code, message }, { status });

/** The caller sent something that a correct page never would. */
class BadRequest extends Error {}

/** A failed query's own message lists its parameters, which can be private. Its cause doesn't. */
export function logError(where: string, error: unknown): void {
  const { cause = error } = (error ?? {}) as { cause?: unknown };
  console.error(`${where}:`, cause instanceof Error ? cause.message : cause);
}

/** Runs one endpoint, and turns whatever stops it into `{ code, message }`. */
export async function answer(
  network: NetworkName,
  work: (open: Open) => Promise<unknown>,
): Promise<Response> {
  try {
    const result = await work(open(network));
    return result instanceof Response ? result : json(result);
  } catch (error) {
    if (error instanceof Refused) return refuse(409, error.code, explain(error.code));
    if (error instanceof BadRequest) return refuse(400, 'BadRequest', error.message);
    if (isHttpError(error)) return refuse(error.status, 'Unavailable', error.body.message);
    logError('API', error);
    return refuse(
      502,
      'StellarUnavailable',
      "Stellar didn't respond. Nothing was sent. Try again.",
    );
  }
}

export const signInFirst = () => refuse(401, 'SignedOut', 'Sign in with GitHub first.');

/** Reads a JSON body as untyped fields. The functions below check each one. */
export async function readBody(request: Request): Promise<Record<string, unknown>> {
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') throw new BadRequest('The request has to be JSON');
  return body as Record<string, unknown>;
}

export function text(value: unknown, name: string, longest = 200): string {
  if (typeof value === 'string' && value !== '' && value.length <= longest) return value;
  throw new BadRequest(`${name} is missing or too long`);
}

export function oneOf<T extends string>(value: unknown, choices: readonly T[], name: string): T {
  if (choices.includes(value as T)) return value as T;
  throw new BadRequest(`${name} has to be one of: ${choices.join(', ')}`);
}

export function wallet(value: unknown): string {
  const address = text(value, 'The wallet');
  if (StrKey.isValidEd25519PublicKey(address)) return address;
  throw new BadRequest('That is not a Stellar account address');
}
