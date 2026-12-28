import { logError } from '#lib/server/api.ts';
import { readDemo } from '@commend/core/demo';
import { app } from '#lib/server/app.ts';
import { latestTips } from '#lib/server/views.ts';

export async function load({ params }) {
  const { config, db } = app();
  return {
    // Only the progress. The rest of that file is secret keys.
    setup: config.demo ? (readDemo(process.env)?.setup ?? null) : null,
    // Null when it couldn't be read, which the page says instead of failing altogether.
    tips: await latestTips(db, params.network).catch((error) => {
      logError('Latest tips', error);
      return null;
    }),
    install: config.github?.slug
      ? `https://github.com/apps/${config.github.slug}/installations/new`
      : null,
  };
}
