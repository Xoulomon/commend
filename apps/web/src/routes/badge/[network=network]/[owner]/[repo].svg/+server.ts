import { readLine } from '@commend/core/boards';
import type { RequestHandler } from './$types';
import { answer, refuse } from '#lib/server/api.ts';
import { drawBadge } from '#lib/server/badge.ts';
import { findRepo } from '#lib/server/views.ts';

/** GitHub shows a copy of this from its own servers, and asks again once it is this old. */
const FRESH_SECONDS = 300;

export const GET: RequestHandler = ({ params, setHeaders }) =>
  answer(params.network, async ({ db }) => {
    const repo = await findRepo(db, params.owner, params.repo);
    if (!repo) return refuse(404, 'NoSuchRepo', 'There is no such repository here.');
    const line = await readLine(db, params.network, 'repositories', repo.githubRepoId);
    setHeaders({ 'cache-control': `public, max-age=${FRESH_SECONDS}` });
    const name = `${repo.owner}/${repo.name}`;
    return new Response(drawBadge(name, params.network, line?.tippers ?? 0, line?.tips ?? 0), {
      headers: { 'content-type': 'image/svg+xml; charset=utf-8' },
    });
  });
