import type { RequestHandler } from './$types';
import { answer, refuse } from '#lib/server/api.ts';
import { readReceipt } from '#lib/server/receipt.ts';

export const GET: RequestHandler = ({ params, locals }) =>
  answer(params.network, async (open) => {
    const receipt = await readReceipt(open, params.id);
    if (!receipt) return refuse(404, 'NoSuchTip', 'There is no such tip on this network.');
    const { receiverGithubId, ...shown } = receipt;
    return { ...shown, isMine: receiverGithubId === locals.user?.githubId };
  });
