import { NETWORK_NAMES } from '@commend/core/networks';
import type { RequestHandler } from '@sveltejs/kit';
import { answerExtension, oneOf, readBody, text, uuid } from '#lib/server/api.ts';
import { postTip } from '#lib/server/extension.ts';

/** Posts a comment as the person who connected the extension. Its webhook makes the tip. */
export const POST: RequestHandler = ({ request }) =>
  answerExtension(request, async (user) => {
    const body = await readBody(request);
    const url = await postTip(user, {
      requestId: uuid(body.requestId, 'The request ID'),
      network: oneOf(body.network, NETWORK_NAMES, 'The network'),
      repo: text(body.repo, 'The repository'),
      number: Number(body.number),
      receiver: text(body.receiver, 'The name', 40),
      amount: text(body.amount, 'The amount', 21),
      currency: text(body.currency, 'The currency', 12),
      note: body.note === '' ? '' : text(body.note, 'The note', 500),
    });
    return { url };
  });
