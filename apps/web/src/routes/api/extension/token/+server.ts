import type { Connection } from '@commend/core/extension';
import { json, type RequestHandler } from '@sveltejs/kit';
import { signInFirst } from '#lib/server/api.ts';
import { endExtensionSession, startExtensionSession } from '#lib/server/session.ts';

/** The connect page asks for this, signed in as usual. The token is shown once and stored as a hash. */
export const POST: RequestHandler = async ({ locals }) => {
  if (!locals.user) return signInFirst();
  const { id, login, avatarUrl } = locals.user;
  const { token, expiresAt } = await startExtensionSession(id);
  const connection: Connection = { token, expiresAt: expiresAt.toISOString(), login, avatarUrl };
  return json(connection, { headers: { 'cache-control': 'no-store' } });
};

/** Disconnects the extension that sends this. */
export const DELETE: RequestHandler = async ({ request }) => {
  await endExtensionSession(request);
  return new Response(null, { status: 204 });
};
