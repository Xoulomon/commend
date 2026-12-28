import { acceptSigned, sendAndWait } from '@commend/core/wallet-transactions';
import type { RequestHandler } from './$types';
import { answer, readBody, refuse, text } from '#lib/server/api.ts';
import { explainRejection } from '#lib/wording.ts';

/** Sends a transaction that this server prepared and a wallet signed, and says what the ledger made
 * of it. Asking again with the same one is safe, and only looks again. */
export const POST: RequestHandler = ({ params, request }) =>
  answer(params.network, async (open) => {
    const envelope = text((await readBody(request)).envelope, 'The transaction', 100_000);
    const accepted = await acceptSigned(open, envelope, open.config.sponsorDailyLimit);
    const { status, reason } = await sendAndWait(open, accepted);
    if (reason) return refuse(409, reason, `${explainRejection(reason)} Nothing was sent.`);
    return { status, txHash: accepted.txHash };
  });
