import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { connect, type Db } from './db.ts';

export const runMigrations = (db: Db) =>
  migrate(db, { migrationsFolder: `${import.meta.dirname}/migrations` });

if (import.meta.main) {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
  const db = connect(process.env.DATABASE_URL);
  await runMigrations(db);
  await db.$client.end();
  console.log('Migrations applied');
}
