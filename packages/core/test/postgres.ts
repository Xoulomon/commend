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
    await createTemplate(process.env.TEST_POSTGRES);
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

async function run(statement: string) {
  const admin = postgres(process.env.TEST_POSTGRES!, { max: 1 });
  await admin.unsafe(statement);
  await admin.end();
}

/** Migrated once. Copying it takes milliseconds. */
async function createTemplate(url: string) {
  await run('create database template_commend');
  const db = connect(`${url}/template_commend`);
  await runMigrations(db);
  await db.$client.end();
}

/** A new, migrated database, so tests can't affect each other. */
export async function createTestDb(): Promise<Db> {
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  await run(`create database ${name} template template_commend`);
  return connect(`${process.env.TEST_POSTGRES}/${name}`);
}
