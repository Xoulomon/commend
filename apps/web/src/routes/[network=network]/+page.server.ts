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
  const shown = (async () => {
    // First, or a tip landing in between would be missed.
    const stamp = await stampNow(network);
    const [board, tips] = await Promise.all([
      find(network, choice, locals.user),
      // Null when it couldn't be read, which the page says instead of failing altogether.
      latestTips(db, network).catch((error) => {
        logError('Latest tips', error);
        return null;
      }),
    ]);
    return { network, stamp, board, tips };
  })();
  return {
    choice,
    // The first page arrives complete. Later the browser shows the board's frame while it waits.
    shown: isDataRequest ? shown : await shown,
    // Only the progress. The rest of that file is secret keys.
    setup: config.demo ? (readDemo(process.env)?.setup ?? null) : null,
    install: config.github?.slug
      ? `https://github.com/apps/${config.github.slug}/installations/new`
      : null,
  };
}
