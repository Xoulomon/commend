import type { RequestHandler } from './$types';
import { answer, signInFirst } from '#lib/server/api.ts';
import { readTabs } from '#lib/server/views.ts';

export const GET: RequestHandler = ({ params, locals }) =>
  answer(params.network, async (open) =>
    locals.user ? { tabs: await readTabs(open, locals.user) } : signInFirst(),
  );
