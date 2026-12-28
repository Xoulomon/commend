import { createHmac } from 'node:crypto';
import type { Db } from '@commend/core/db';
import { jobs, webhookDeliveries } from '@commend/core/schema';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createTestDb } from '../../../packages/core/test/postgres.ts';

const SECRET = 'a test secret';
let db: Db;
let send: (body: string, headers: Record<string, string>) => Promise<Response>;

beforeAll(async () => {
  db = await createTestDb();
  Object.assign(process.env, {
    ...{ APP_URL: 'http://localhost:3000', GITHUB_APP_ID: '1', GITHUB_PRIVATE_KEY: 'unused' },
    GITHUB_WEBHOOK_SECRET: SECRET,
    DATABASE_URL: `${process.env.TEST_POSTGRES}/${db.$client.options.database}`,
  });
  const { POST } = await import('../src/routes/webhooks/github/+server.ts');
  send = async (body, headers) => {
    const request = new Request('http://localhost/webhooks/github', {
      ...{ method: 'POST', body, headers },
    });
    return POST({ request } as Parameters<typeof POST>[0]);
  };
});
afterAll(async () => {
  const { app } = await import('../src/lib/server/app.ts');
  await Promise.all([db.$client.end(), app().db.$client.end()]);
});

const body = JSON.stringify({ action: 'created', comment: { body: 'Grüße 👋' } });
const headers = (signature: string, delivery = 'one') => ({
  ...{ 'x-github-event': 'issue_comment', 'x-github-delivery': delivery },
  'x-hub-signature-256': signature,
});
const sign = (text: string, secret = SECRET) =>
  `sha256=${createHmac('sha256', secret).update(text).digest('hex')}`;

test('a bad signature gets 401 and stores nothing', async () => {
  const attempts = [
    headers(sign(body, 'wrong')),
    headers(sign(`${body} `)),
    headers('sha256=00'),
    { 'x-github-event': 'issue_comment', 'x-github-delivery': 'one' },
  ];
  for (const attempt of attempts) {
    const response = await send(body, attempt);
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ code: 'BadSignature' });
  }
  expect(await db.$count(webhookDeliveries)).toBe(0);
});

test('a signed delivery is stored, queued once and acknowledged with 202', async () => {
  expect((await send(body, headers(sign(body)))).status).toBe(202);
  expect((await send(body, headers(sign(body)))).status).toBe(202);
  expect(await db.select().from(webhookDeliveries)).toMatchObject([
    { deliveryId: 'one', event: 'issue_comment', payload: JSON.parse(body), processedAt: null },
  ]);
  expect(await db.$count(jobs)).toBe(1);
});
