import { error, redirect, type RequestHandler } from '@sveltejs/kit';
import { finishLogin } from '#lib/server/github-login.ts';
import { cookieOptions, safePath, startSession } from '#lib/server/session.ts';

export const GET: RequestHandler = async ({ url, cookies }) => {
  const saved = cookies.get('commend_login');
  cookies.delete('commend_login', cookieOptions());
  const { state, to } = saved ? (JSON.parse(saved) as { state: string; to: string }) : {};
  if (!state || url.searchParams.get('state') !== state) {
    error(400, 'That sign-in link is old or was opened elsewhere. Please sign in again.');
  }
  const code = url.searchParams.get('code');
  // They pressed Cancel on GitHub.
  if (!code) redirect(302, safePath(to ?? null));
  let user;
  try {
    user = await finishLogin(code);
  } catch (reason) {
    console.error(reason instanceof Error ? reason.message : reason);
    error(502, "GitHub didn't complete the sign-in. Please try again.");
  }
  await startSession(cookies, user.id);
  redirect(302, safePath(to ?? null));
};
