import { error, redirect, type RequestHandler } from '@sveltejs/kit';
import { app } from '#lib/server/app.ts';

/** The extension links here, because only the server knows which GitHub App it runs. */
export const GET: RequestHandler = () => {
  const { github } = app().config;
  if (!github?.slug) error(503, "GitHub isn't set up on this server.");
  redirect(302, `https://github.com/apps/${github.slug}/installations/new`, {
    external: ['https://github.com'],
  });
};
