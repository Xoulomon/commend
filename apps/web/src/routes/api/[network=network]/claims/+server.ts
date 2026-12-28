import { enqueue } from '@commend/core/jobs';
import type { RequestHandler } from './$types';
import { answer, signInFirst } from '#lib/server/api.ts';

/** Asks the worker to pay everything waiting for the signed-in person. */
export const POST: RequestHandler = ({ params, locals }) =>
  answer(params.network, async ({ db }) => {
    if (!locals.user) return signInFirst();
    await enqueue(db, 'claim_tips', params.network, { githubId: `${locals.user.githubId}` });
    return new Response(null, { status: 202 });
  });
