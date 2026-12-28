import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema.ts';

export function connect(url: string) {
  // Notices are routine ("relation already exists, skipping") and would clutter the log.
  const client = postgres(url, { max: 10, connect_timeout: 5, onnotice: () => {} });
  return drizzle({ client, schema, casing: 'snake_case' });
}

export type Db = ReturnType<typeof connect>;
/** What a function takes when its writes must share the caller's transaction. */
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
