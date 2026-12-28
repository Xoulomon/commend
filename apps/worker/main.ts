import { loadConfig } from '@commend/core/config';
import { connect } from '@commend/core/db';
import { beat, HEARTBEAT_MS } from '@commend/core/health';

const config = loadConfig(process.env);
const db = connect(config.databaseUrl);

let stopping = false;
let wake = () => {};
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    stopping = true;
    wake();
  });
}

console.log('Worker started');
while (!stopping) {
  try {
    await beat(db);
  } catch (error) {
    // Postgres may be restarting. /healthz turns red by itself if this goes on.
    console.error('Heartbeat failed:', error instanceof Error ? error.message : error);
  }
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, HEARTBEAT_MS);
    wake = () => {
      clearTimeout(timer);
      resolve();
    };
    if (stopping) wake();
  });
}
await db.$client.end();
console.log('Worker stopped');
