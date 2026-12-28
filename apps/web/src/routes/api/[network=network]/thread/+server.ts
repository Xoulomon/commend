import { Refused } from '@commend/core/chain';
import { findThread, parseThreadUrl } from '@commend/core/web-tips';
import type { RequestHandler } from './$types';
import { answer, refuse } from '#lib/server/api.ts';

/** The people on a public thread who can be tipped. */
export const GET: RequestHandler = ({ params, url, locals }) =>
  answer(params.network, async ({ db, github }) => {
    if (!github) return refuse(503, 'GitHubOff', "GitHub isn't set up on this server.");
    const ref = parseThreadUrl(url.searchParams.get('url') ?? '');
    const found = ref && (await findThread(db, github, ref, locals.user?.githubId ?? 0));
    if (!found) throw new Refused('NoSuchThread');
    const { repo, eligible } = found;
    return {
      thread: `${repo.owner}/${repo.name}#${ref.number}`,
      currency: repo.defaultCurrency,
      people: eligible.map(({ person, reason }) => ({ login: person.login, reason })),
    };
  });
