import { acceptSigned, sendAndWait } from '@commend/core/wallet-transactions';
import type { RequestHandler } from './$types';
import { answer, logError, readBody, refuse, text } from '#lib/server/api.ts';
import { explainRejection } from '#lib/wording.ts';

/** Sends a transaction that this server prepared and a wallet signed, and says what the ledger made
 * of it. Asking again with the same one is safe, and only looks again. */
export const POST: RequestHandler = ({ params, request }) =>
  answer(params.network, async (open) => {
    const envelope = text((await readBody(request)).envelope, 'The transaction', 100_000);
    const accepted = await acceptSigned(open, envelope, open.config.sponsorDailyLimit);
    // From here it may land whatever happens to us, and the worker keeps looking.
    const { status, reason } = await sendAndWait(open, accepted).catch((error) => {
      logError('Watching a transaction', error);
      return { status: 'pending' as const, reason: null };
    });
    if (reason) {
      const wait = 'We keep trying for up to five minutes, so wait before you send another.';
      return refuse(409, reason, `${explainRejection(reason)} ${wait}`);
    }
    return { status, txHash: accepted.txHash };
  });
