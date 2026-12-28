import { randomBytes } from 'node:crypto';
import { error, redirect, type RequestHandler } from '@sveltejs/kit';
import { app } from '#lib/server/app.ts';
import { cookieOptions, safePath } from '#lib/server/session.ts';

/** Sends the visitor to GitHub, or in the demo to a list of sample people. */
export const GET: RequestHandler = ({ url, cookies }) => {
  const { config } = app();
  const to = safePath(url.searchParams.get('to'));
  if (config.demo) redirect(302, `/auth/demo?to=${encodeURIComponent(to)}`);
  if (!config.github?.clientId) error(503, "GitHub sign-in isn't set up on this server.");
  // Comes back in the address, so that nobody can sign a visitor in to someone else's account.
  const state = randomBytes(24).toString('base64url');
  cookies.set('commend_login', JSON.stringify({ state, to }), { ...cookieOptions(), maxAge: 600 });
  const query = new URLSearchParams({
    ...{ client_id: config.github.clientId, state },
    redirect_uri: `${config.appUrl}/auth/github/callback`,
  });
  redirect(302, `https://github.com/login/oauth/authorize?${query}`, {
    external: ['https://github.com'],
  });
};
