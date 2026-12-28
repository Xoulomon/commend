import { logError } from '#lib/server/api.ts';
import { open } from '#lib/server/app.ts';
import { readTabs } from '#lib/server/views.ts';

export async function load({ params, locals }) {
  const running = open(params.network);
  if (!locals.user) return { tabs: [], failed: false };
  try {
    return { tabs: await readTabs(running, locals.user), failed: false };
  } catch (error) {
    logError('Sending limits', error);
    return { tabs: [], failed: true };
  }
}
