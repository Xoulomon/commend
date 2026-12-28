import { json } from '@sveltejs/kit';
import { checkHealth } from '@commend/core/health';
import { app } from '#lib/server/app.ts';

export async function GET() {
  const { config, db } = app();
  const health = await checkHealth(db, config.networks);
  return json(health, {
    status: health.ok ? 200 : 503,
    headers: { 'cache-control': 'no-store' },
  });
}
