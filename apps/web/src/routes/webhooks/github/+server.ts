import { json, type RequestHandler } from '@sveltejs/kit';
import { isSigned, storeDelivery } from '@commend/core/webhooks';
import { app } from '#lib/server/app.ts';

const refuse = (status: number, code: string, message: string) =>
  json({ code, message }, { status });

/** GitHub waits ten seconds at most, so this only stores the delivery. The worker does the rest. */
export const POST: RequestHandler = async ({ request }) => {
  const { config, db } = app();
  if (!config.github) return refuse(503, 'GitHubOff', 'The GitHub App is not set up here');
  const body = new Uint8Array(await request.arrayBuffer());
  if (!isSigned(config.github.webhookSecret, body, request.headers.get('x-hub-signature-256'))) {
    return refuse(401, 'BadSignature', 'The signature does not match');
  }
  const delivery = request.headers.get('x-github-delivery');
  const event = request.headers.get('x-github-event');
  if (!delivery || !event) return refuse(400, 'BadDelivery', 'GitHub headers are missing');
  await storeDelivery(db, delivery, event, JSON.parse(new TextDecoder().decode(body)));
  return new Response(null, { status: 202 });
};
