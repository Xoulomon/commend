import { app } from '#lib/server/app.ts';
import { userToken } from '#lib/server/github-login.ts';

/** Connecting is only worth it while Commend can still post as this person. */
export async function load({ locals }) {
  if (app().config.demo || !locals.user) return { canPost: false };
  return { canPost: (await userToken(locals.user)) !== null };
}
