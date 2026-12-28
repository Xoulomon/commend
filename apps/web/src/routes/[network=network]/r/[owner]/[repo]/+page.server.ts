import { readLine } from '@commend/core/boards';
import { repos } from '@commend/core/schema';
import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { TIPS } from '#lib/board.ts';
import { app } from '#lib/server/app.ts';
import { stampNow } from '#lib/server/board.ts';
import { findRepo, latestTips } from '#lib/server/views.ts';

export async function load({ params, depends }) {
  depends(TIPS);
  const { db } = app();
  const { network } = params;
  const stamp = await stampNow(network);
  const repo = await findRepo(db, params.owner, params.repo);
  // The same words for a private repository, which nobody should learn exists.
  if (!repo) error(404, "There's no public repository with Commend at this address.");
  const [line, tips] = await Promise.all([
    readLine(db, network, 'repositories', repo.githubRepoId),
    latestTips(db, network, 12, eq(repos.id, repo.id)),
  ]);
  return { stamp, owner: repo.owner, repo: repo.name, line, tips };
}
