import { readDemo } from '@commend/core/demo';
import { people } from '@commend/fixtures/github';
import { Keypair, TransactionBuilder } from '@stellar/stellar-sdk';
import { json, type RequestHandler } from '@sveltejs/kit';
import { answer, readBody, refuse, signInFirst, text } from '#lib/server/api.ts';
import { app } from '#lib/server/app.ts';

/** The sample wallet of whichever sample person is signed in. */
function sampleKey(login: string | undefined): Keypair | null {
  if (!app().config.demo || !login || !(login in people)) return null;
  const secret = readDemo(process.env)?.accounts[login];
  return secret ? Keypair.fromSecret(secret) : null;
}

/** Demo only. The keys are throwaway testnet ones, and each person can use only their own. */
export const GET: RequestHandler = ({ locals }) => {
  const key = sampleKey(locals.user?.login);
  if (!key) return refuse(404, 'NoSampleWallet', 'There is no sample wallet here');
  return json({ address: key.publicKey() });
};

export const POST: RequestHandler = ({ locals, request }) =>
  answer('testnet', async ({ chain }) => {
    const key = sampleKey(locals.user?.login);
    if (!key) return signInFirst();
    const envelope = text((await readBody(request)).envelope, 'The transaction', 100_000);
    const transaction = TransactionBuilder.fromXdr(envelope, chain.network.passphrase);
    transaction.sign(key);
    return { signedTxXdr: transaction.toXdr() };
  });
