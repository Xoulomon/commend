import type { ServerInit } from '@sveltejs/kit/hooks';
import { app } from '#lib/server/app.ts';

// A bad configuration stops the server at startup, not on the first request.
export const init: ServerInit = () => {
  app();
};
