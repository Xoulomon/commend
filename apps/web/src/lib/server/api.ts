import { Refused } from '@commend/core/chain';
import { messageOf } from '@commend/core/db';
import type { users } from '@commend/core/schema';
import type { NetworkName } from '@commend/core/networks';
import { StrKey } from '@stellar/stellar-sdk';
import { isHttpError, json } from '@sveltejs/kit';
import { explain } from '../wording.ts';
import { open, type Open } from './app.ts';
import { readExtensionSession } from './session.ts';

export const refuse = (status: number, code: string, message: string) =>
  json({ code, message }, { status });

/** The caller sent something that a correct page never would. */
class BadRequest extends Error {}

export const logError = (where: string, error: unknown) =>
  console.error(`${where}:`, messageOf(error));

/** Runs one endpoint, and turns whatever stops it into `{ code, message }`. */
export const answer = (network: NetworkName, work: (open: Open) => Promise<unknown>) =>
  attempt(() => work(open(network)), "Stellar didn't respond. Nothing was sent. Try again.");

/** The same for the extension's endpoints, which only its own token opens. */
export const answerExtension = (
  request: Request,
  work: (user: typeof users.$inferSelect) => Promise<unknown>,
) =>
  attempt(async () => {
    const user = await readExtensionSession(request);
    return user ? work(user) : refuse(401, 'SignInAgain', explain('SignInAgain'));
  }, "GitHub or Stellar didn't respond. Nothing was posted. Try again.");

async function attempt(work: () => Promise<unknown>, noAnswer: string): Promise<Response> {
  try {
    const result = await work();
    return result instanceof Response ? result : json(result);
  } catch (error) {
    if (error instanceof Refused) return refuse(409, error.code, explain(error.code));
    if (error instanceof BadRequest) return refuse(400, 'BadRequest', error.message);
    if (isHttpError(error)) return refuse(error.status, 'Unavailable', error.body.message);
    logError('API', error);
    return refuse(502, 'StellarUnavailable', noAnswer);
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

export function uuid(value: unknown, name: string): string {
  const id = text(value, name);
  if (/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)) return id;
  throw new BadRequest(`${name} is not a UUID`);
}

export function wallet(value: unknown): string {
  const address = text(value, 'The wallet');
  if (StrKey.isValidEd25519PublicKey(address)) return address;
  throw new BadRequest('That is not a Stellar account address');
}
