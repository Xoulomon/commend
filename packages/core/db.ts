import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema.ts';

export function connect(url: string) {
  // Notices are routine ("relation already exists, skipping") and would clutter the log.
  const client = postgres(url, { max: 10, connect_timeout: 5, onnotice: () => {} });
  return drizzle({ client, schema, casing: 'snake_case' });
}

/** Runs `work` while no other process holds a lock of this name. Postgres frees it by itself if this
 * process dies. */
export async function withLock<T>(db: Db, name: string, work: () => Promise<T>): Promise<T> {
  const connection = await db.$client.reserve();
  try {
    await connection`select pg_advisory_lock(hashtext(${name}))`;
    try {
      return await work();
    } finally {
      await connection`select pg_advisory_unlock(hashtext(${name}))`;
    }
  } finally {
    connection.release();
  }
}

export type Db = ReturnType<typeof connect>;
/** What a function takes when its writes must share the caller's transaction. */
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
