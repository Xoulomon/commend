import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { connect, type Db } from '../db.ts';
import { runMigrations } from '../migrate.ts';

const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8' }).trim();

/** Vitest global setup: one throwaway Postgres per run, on a free port. Needs only Docker. */
export default async function setup() {
  const id = docker(
    ...['run', '--detach', '--rm', '--publish', '127.0.0.1::5432'],
    ...['--env', 'POSTGRES_HOST_AUTH_METHOD=trust', '--tmpfs', '/var/lib/postgresql/data'],
    'postgres:16-alpine',
  );
  const teardown = () => void docker('rm', '--force', id);
  try {
    process.env.TEST_POSTGRES = `postgres://postgres@${docker('port', id, '5432/tcp')}`;
    await waitUntilReady(process.env.TEST_POSTGRES);
  } catch (error) {
    teardown();
    throw error;
  }
  return teardown;
}

async function waitUntilReady(url: string) {
  for (let attempt = 1; ; attempt++) {
    const client = postgres(url, { max: 1, connect_timeout: 2 });
    try {
      return await client`select 1`;
    } catch (error) {
      if (attempt === 60) throw error;
      await new Promise((resolve) => setTimeout(resolve, 250));
    } finally {
      await client.end();
    }
  }
}

/** A new, migrated database, so test files can't affect each other. */
export async function createTestDb(): Promise<Db> {
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  const admin = postgres(process.env.TEST_POSTGRES!, { max: 1 });
  await admin.unsafe(`create database ${name}`);
  await admin.end();
  const db = connect(`${process.env.TEST_POSTGRES}/${name}`);
  await runMigrations(db);
  return db;
}
