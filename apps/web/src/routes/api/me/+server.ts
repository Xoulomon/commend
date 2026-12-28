import { json, type RequestHandler } from '@sveltejs/kit';
import { deleteAccount, openTabsOf } from '#lib/server/account.ts';
import { answer, refuse, signInFirst } from '#lib/server/api.ts';
import { endSession } from '#lib/server/session.ts';

export const GET: RequestHandler = ({ locals }) =>
  locals.user
    ? json({ login: locals.user.login, avatarUrl: locals.user.avatarUrl })
    : signInFirst();

export const DELETE: RequestHandler = ({ locals, cookies }) =>
  answer('testnet', async () => {
    const { user } = locals;
    if (!user) return signInFirst();
    const open = await openTabsOf(user);
    if (open.length > 0) {
      return refuse(
        409,
        'TabsOpen',
        `Revoke your Tabs first (${open.join(', ')}). Deleting your account doesn't cancel them.`,
      );
    }
    await deleteAccount(user);
    await endSession(cookies);
    return new Response(null, { status: 204 });
  });
