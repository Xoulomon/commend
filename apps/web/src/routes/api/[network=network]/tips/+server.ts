import { Refused } from '@commend/core/chain';
import { createQrTip } from '@commend/core/deposits';
import { parseAmount } from '@commend/core/money';
import { createWalletTip, parseThreadUrl } from '@commend/core/web-tips';
import type { RequestHandler } from './$types';
import { answer, oneOf, readBody, refuse, text, wallet } from '#lib/server/api.ts';

/** Creates a tip that the sender's own wallet has to sign, or one to be paid by QR code. Nobody needs
 * to be signed in. */
export const POST: RequestHandler = ({ params, request, locals }) =>
  answer(params.network, async (open) => {
    if (!open.github) return refuse(503, 'GitHubOff', "GitHub isn't set up on this server.");
    const body = await readBody(request);
    const thread = parseThreadUrl(text(body.thread, 'The thread'));
    if (!thread) throw new Refused('NoSuchThread');
    const amount = parseAmount(text(body.amount, 'The amount'));
    if (!amount.ok) {
      return refuse(400, 'BadAmount', 'The amount has to be a positive number, such as 5 or 0.25.');
    }
    const tip = {
      ...{ thread, amount: amount.units, hidden: body.hidden === true },
      receiver: text(body.receiver, 'The receiver'),
      currency: text(body.currency, 'The currency'),
      note: body.note ? text(body.note, 'The note', 120) : null,
    };
    if (oneOf(body.pay, ['wallet', 'qr'], 'How to pay') === 'qr') {
      const refundAddress = body.refund ? wallet(body.refund) : null;
      return {
        tipId: await createQrTip(open, open.github, locals.user, { ...tip, refundAddress }),
      };
    }
    const { tipId, submission } = await createWalletTip(open, open.github, locals.user, {
      ...{ ...tip, wallet: wallet(body.wallet) },
    });
    return { tipId, envelope: submission.envelope, txHash: submission.txHash };
  });
