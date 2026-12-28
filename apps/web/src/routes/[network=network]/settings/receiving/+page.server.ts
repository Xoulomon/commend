import { logError } from '#lib/server/api.ts';
import { open } from '#lib/server/app.ts';
import { readReceiving } from '#lib/server/views.ts';

export async function load({ params, locals }) {
  const running = open(params.network);
  if (!locals.user) return { receiving: null };
  return {
    receiving: await readReceiving(running, locals.user).catch((error) => {
      logError('Receiving', error);
      return null;
    }),
  };
}
