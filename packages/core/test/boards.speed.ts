/**
 * Times every board with 50,000 made-up tips, in a throwaway Postgres.
 *
 *   pnpm test:boards
 */
import { sql } from 'drizzle-orm';
import { boardStamp, readBoard, type BoardFilter } from '../boards.ts';
import startPostgres, { createTestDb } from './postgres.ts';

const TIPS = 50_000;
const ROUNDS = 20;

const stopPostgres = await startPostgres();
const db = await createTestDb();
try {
  await db.execute(
    sql`insert into installations (github_installation_id, account_login) values (1, 'org')`,
  );
  await db.execute(sql`insert into users (github_id, login)
    select n, 'person-' || n from generate_series(1, 5000) n`);
  await db.execute(sql`insert into repos (github_repo_id, installation_id, owner, name, is_private)
    select n, 1, 'owner-' || n % 100, 'repo-' || n, n % 10 = 0 from generate_series(1, 500) n`);
  // The same sequence of "random" numbers each time.
  await db.execute(sql`create table made as
    select n, gen_random_uuid() as command, gen_random_uuid() as tip,
      1 + (n * 7919::bigint) % 5000 as tipper, 1 + (n * 104729::bigint) % 5000 as receiver,
      1 + (n * 31::bigint) % 500 as repo, now() - make_interval(mins => n * 4) as at,
      (array['XLM', 'USDC', 'EURC'])[1 + n % 3] as currency
    from generate_series(1, ${sql.raw(`${TIPS}`)}) n`);
  await db.execute(sql`insert into commands (id, network, source, repo_id, thread_number, currency, total, created_at)
    select command, 'testnet', 'web', repos.id, 1, currency, 10000000, at
    from made join repos on github_repo_id = made.repo`);
  await db.execute(sql`insert into tips (id, network, command_id, tipper_user_id, hidden, receiver_github_id, amount, usd_cents, state, created_at)
    select tip, 'testnet', command, case when n % 5 > 0 then users.id end, n % 5 = 0, receiver,
      (1 + n % 50) * 1000000, case when n % 20 > 0 then 1 + n % 500 end,
      (array['paid', 'paid', 'paid', 'held', 'refunded'])[1 + n % 5]::tip_state, at
    from made join users on github_id = made.tipper`);
  await db.execute(sql`analyze`);

  const all = { sort: 'tippers', days: null, currency: null, owner: null, search: null } as const;
  const boards: Record<string, BoardFilter> = {
    'repositories, 30 days (the home page)': { ...all, board: 'repositories', days: 30 },
    'repositories, all time': { ...all, board: 'repositories' },
    'received, all time': { ...all, board: 'received' },
    'given, all time, by value': { ...all, board: 'given', sort: 'value' },
    'received, all time, USDC, searched': {
      ...all,
      board: 'received',
      currency: 'USDC',
      search: '42',
    },
  };
  const reads: Record<string, () => Promise<unknown>> = {
    ...Object.fromEntries(
      Object.entries(boards).map(([name, filter]) => [
        name,
        () => readBoard(db, 'testnet', filter, { limit: 10 }),
      ]),
    ),
    'one repository': () =>
      readBoard(db, 'testnet', boards['repositories, all time']!, { limit: 1, id: 7 }),
    'has anything changed? (live updates)': () => boardStamp(db, 'testnet'),
  };
  console.log(`${await db.$count(sql`tips`)} tips. Milliseconds over ${ROUNDS} reads:\n`);
  console.log(`${''.padEnd(42)}median  slowest`);
  for (const [name, read] of Object.entries(reads)) {
    const times: number[] = [];
    for (let round = 0; round < ROUNDS; round++) {
      const started = performance.now();
      await read();
      times.push(performance.now() - started);
    }
    times.sort((a, b) => a - b);
    const show = (time: number) => time.toFixed(0).padStart(6);
    console.log(`${name.padEnd(42)}${show(times[ROUNDS / 2]!)}  ${show(times.at(-1)!)}`);
  }
} finally {
  await db.$client.end();
  stopPostgres();
}
