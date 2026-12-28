import { readDemo } from '@commend/core/demo';
import { readChoice, TIPS } from '#lib/board.ts';
import { logError } from '#lib/server/api.ts';
import { app } from '#lib/server/app.ts';
import { find, stampNow } from '#lib/server/board.ts';
import { latestTips } from '#lib/server/views.ts';

export async function load({ params, url, locals, depends, isDataRequest }) {
  depends(TIPS);
  const { config, db } = app();
  const { network } = params;
  const codes = config.networks[network]?.currencies.map(({ code }) => code) ?? [];
  const choice = readChoice(url.searchParams, codes);
  const stamp = await stampNow(network);
  const board = find(network, choice, locals.user);
  return {
    ...{ choice, stamp },
    // The first page arrives complete. Later the browser shows the board's frame while it waits.
    board: isDataRequest ? board : await board,
    // Only the progress. The rest of that file is secret keys.
    setup: config.demo ? (readDemo(process.env)?.setup ?? null) : null,
    // Null when it couldn't be read, which the page says instead of failing altogether.
    tips: await latestTips(db, network).catch((error) => {
      logError('Latest tips', error);
      return null;
    }),
    install: config.github?.slug
      ? `https://github.com/apps/${config.github.slug}/installations/new`
      : null,
  };
}
