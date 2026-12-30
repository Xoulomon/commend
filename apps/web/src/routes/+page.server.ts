import { logError } from '#lib/server/api.ts';
import { app } from '#lib/server/app.ts';
import { latestTips } from '#lib/server/views.ts';

export async function load() {
  const { config, db } = app();
  return {
    // The story is made up, so it ends with tips that aren't. Without them the page still stands.
    tips: await latestTips(db, 'testnet').catch((error) => {
      logError('Tips on the welcome page', error);
      return [];
    }),
    install: config.github?.slug
      ? `https://github.com/apps/${config.github.slug}/installations/new`
      : null,
  };
}
