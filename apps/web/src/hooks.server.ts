import type { Handle, HandleServerError, ServerInit } from '@sveltejs/kit/hooks';
import { logError, refuse } from '#lib/server/api.ts';
import { app } from '#lib/server/app.ts';
import { readSession } from '#lib/server/session.ts';

// A bad configuration stops the server at startup, not on the first request.
export const init: ServerInit = () => {
  const { db } = app();
  // Its open connections would keep a stopped server running.
  process.on('sveltekit:shutdown', () => void db.$client.end());
};

export const handle: Handle = async ({ event, resolve }) => {
  const { request, url } = event;
  const isWebhook = url.pathname.startsWith('/webhooks/');
  // GitHub signs its requests. Everything else that changes something must come from our own pages.
  if (!['GET', 'HEAD'].includes(request.method) && !isWebhook) {
    if (request.headers.get('origin') !== url.origin) {
      return refuse(403, 'WrongOrigin', 'That request came from another site');
    }
  }
  event.locals.user = isWebhook ? null : await readSession(event.cookies);
  const response = await resolve(event);
  response.headers.set('x-content-type-options', 'nosniff');
  response.headers.set('referrer-policy', 'strict-origin-when-cross-origin');
  return response;
};

export const handleError: HandleServerError = (caught) => {
  if (caught.kind === 'app') return caught.error;
  if (caught.kind === 'framework' && caught.error.status === 404) {
    return { message: "There's nothing at this address." };
  }
  const { error } = caught;
  logError('Page', error);
  return { message: "Something went wrong on our side. Your tips aren't affected." };
};
