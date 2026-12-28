import { people } from '@commend/fixtures/github';
import { error, fail } from '@sveltejs/kit';
import { app, open } from '#lib/server/app.ts';
import { latestTips } from '#lib/server/views.ts';
import { readPractice, signedComment } from '#lib/server/practice.ts';
import type { Actions } from './$types';

/** Only the demo simulates GitHub, and only on testnet. */
function checkOpen(network: 'testnet' | 'mainnet') {
  if (!app().config.demo || network !== 'testnet') error(404, "There's nothing at this address.");
  open(network);
}

/** A sample person who is signed in writes as themselves, and anyone else as Mina. */
const writer = (login: string | undefined) => (login && login in people ? login : 'mina');

export async function load({ params, locals }) {
  checkOpen(params.network);
  const [newest = null] = await latestTips(app().db, params.network, 1);
  return { ...(await readPractice()), newest, writer: writer(locals.user?.login) };
}

export const actions: Actions = {
  default: async ({ params, locals, request, fetch }) => {
    checkOpen(params.network);
    const body = String((await request.formData()).get('body') ?? '').trim();
    if (!/^\s*\/tip\b/im.test(body)) {
      return fail(400, { body, problem: 'Start a line with /tip. For example: /tip @tunde 5 XLM' });
    }
    if (body.length > 500) return fail(400, { body, problem: 'Keep it under 500 characters.' });
    const delivery = signedComment(writer(locals.user?.login), body);
    const answer = await fetch('/webhooks/github', { method: 'POST', ...delivery });
    if (!answer.ok) return fail(502, { body, problem: "The webhook didn't take it. Try again." });
    return { body: '', problem: null };
  },
};
