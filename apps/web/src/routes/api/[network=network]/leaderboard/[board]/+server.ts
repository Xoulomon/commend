import type { RequestHandler } from './$types';
import { BOARDS, readChoice } from '#lib/board.ts';
import { answer, refuse, signInFirst } from '#lib/server/api.ts';
import { board } from '#lib/server/board.ts';

export const GET: RequestHandler = ({ params, url, locals }) =>
  answer(params.network, async ({ chain }) => {
    if (!Object.hasOwn(BOARDS, params.board)) {
      return refuse(404, 'NoSuchBoard', 'There is no such board.');
    }
    const query = new URLSearchParams(url.searchParams);
    query.set('board', params.board);
    const codes = chain.network.currencies.map(({ code }) => code);
    return (await board(params.network, readChoice(query, codes), locals.user)) ?? signInFirst();
  });
