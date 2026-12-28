import { json } from '@sveltejs/kit';
import { readDemo } from '@commend/core/demo';
import { checkHealth } from '@commend/core/health';
import { app } from '#lib/server/app.ts';

export async function GET() {
  const { config, db, chains } = app();
  const health = await checkHealth(
    db,
    config.networks,
    chains,
    config.demo ? readDemo(process.env) : undefined,
  );
  return json(health, {
    status: health.ok ? 200 : 503,
    headers: { 'cache-control': 'no-store' },
  });
}
