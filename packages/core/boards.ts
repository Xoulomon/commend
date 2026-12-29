/** Every ranking and total. What may be shown is decided here and nowhere else (PRD section 9). */
import { and, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { Db } from './db.ts';
import type { NetworkName } from './networks.ts';
import { showAmount } from './replies.ts';
import { commands, jobs, repos, tips, users } from './schema.ts';
import { isPublic } from './web-tips.ts';

export type Board = 'repositories' | 'received' | 'given' | 'mine';
export type Sort = 'tippers' | 'value' | 'tips' | 'latest';

export interface BoardFilter {
  board: Board;
  sort: Sort;
  /** Null means all time. */
  days: number | null;
  currency: string | null;
  /** Of the repository the tips were made in. */
  owner: string | null;
  search: string | null;
}

export interface BoardRow {
  /** GitHub's ID of the repository or person. */
  id: string;
  rank: number;
  /** "owner/name" or a login. */
  name: string;
  avatarUrl: string | null;
  /** Distinct tippers. On the Given board, distinct people tipped. */
  tippers: number;
  /** US dollars, or the chosen currency. Null when no tip had a price. */
  value: string | null;
  tips: number;
  latest: string | null;
}

/** Tips that anyone may see and that count: sent, not returned, in a public repository. A query
 * using this has to join `commands` and `repos`. */
export const isCounted = (network: NetworkName) =>
  and(eq(tips.network, network), inArray(tips.state, ['held', 'paid']), isPublic)!;

/** No price came in time. While its job is there, the worker is still looking. */
const isUnpriced = sql`${tips.usdCents} is null and not exists (
  select from ${jobs} where ${jobs.key} = 'price_tip:' || ${tips.network} || ':' || ${tips.id})`;

/** Someone counts as a tipper once they have given this much, so dust can't buy a rank. */
const LEAST_CENTS = 5;

const dollars = (cents: bigint) => `${cents / 100n}.${`${cents % 100n}`.padStart(2, '0')}`;
/** `%` and `_` mean themselves in a search. */
const containing = (text: string) => `%${text.replace(/[\\%_]/g, '\\$&')}%`;

interface Row extends Record<string, unknown> {
  id: string;
  rank: number;
  name: string;
  avatar_url: string | null;
  tippers: number;
  value: string | null;
  tips: number;
  latest: string | null;
  unpriced: number;
}

/** Ranks everyone who passes the filter. A search only narrows what is shown, so it never changes
 * a rank. `mine` holds GitHub's IDs of the repositories that this person can administer. */
export async function readBoard(
  db: Db,
  network: NetworkName,
  filter: BoardFilter,
  { limit, mine = [], id }: { limit: number; mine?: number[]; id?: number },
): Promise<{ rows: BoardRow[]; hasMore: boolean; unpriced: number }> {
  const { board, sort, days, currency, owner, search } = filter;
  const isGiven = board === 'given';
  // A hidden tip stores no tipper. It has no line on the Given board, and `count` skips its null.
  const receiver = sql`${tips.receiverGithubId}::text`;
  const tipper = sql`${tips.tipperUserId}::text`;
  const lines: Record<Board, { key: SQL; other: SQL; names: SQL }> = {
    repositories: { key: sql`${repos.id}::text`, other: tipper, names: namesOfRepos(isPublic!) },
    mine: {
      key: sql`${repos.id}::text`,
      other: tipper,
      names: namesOfRepos(and(isPublic, inArray(repos.githubRepoId, mine))!),
    },
    received: {
      key: sql`case when ${tips.receiverDeleted} then null else ${receiver} end`,
      other: tipper,
      names: namesOfUsers(sql`${users.githubId}::text`),
    },
    given: { key: tipper, other: receiver, names: namesOfUsers(sql`${users.id}::text`) },
  };
  const { key, other, names } = lines[board];
  const where = and(
    isCounted(network),
    isGiven ? sql`${tips.tipperUserId} is not null` : undefined,
    days === null ? undefined : sql`${tips.createdAt} > now() - make_interval(days => ${days})`,
    currency ? eq(commands.currency, currency) : undefined,
    owner ? eq(sql`lower(${repos.owner})`, owner.toLowerCase()) : undefined,
  );
  const found = await db.execute<Row>(sql`
    with pairs as (
      select ${key} as key, ${other} as other, sum(${tips.usdCents}) as cents,
        sum(${tips.amount}) as amount, count(*) as tips,
        count(*) filter (where ${isUnpriced}) as unpriced, max(${tips.createdAt}) as latest
      from ${tips}
      join ${commands} on ${commands.id} = ${tips.commandId}
      join ${repos} on ${repos.id} = ${commands.repoId}
      where ${where} group by 1, 2
    ), totals as (
      select key, count(other) filter (where cents >= ${LEAST_CENTS}) as tippers,
        ${currency ? sql`sum(amount)` : sql`sum(cents)`} as value, sum(tips) as tips,
        sum(unpriced) as unpriced, max(latest) as latest
      from pairs group by key
    ), ranked as (
      select names.id, names.name, names.avatar_url, value, latest,
        coalesce(tippers, 0)::int as tippers, coalesce(tips, 0)::int as tips,
        coalesce(sum(unpriced) over (), 0)::int as unpriced,
        (row_number() over (
          order by coalesce(${sql.identifier(sort)}, ${sort === 'latest' ? sql`'-infinity'` : sql`0`}) desc,
            coalesce(value, 0) desc, coalesce(tips, 0) desc,
            lower(names.name) collate "C", names.id
        ))::int as rank
      from (${names}) names
      ${board === 'mine' ? sql`left join` : sql`join`} totals on totals.key = names.key
    )
    select * from ranked
    where ${search ? sql`name ilike ${containing(search)}` : sql`true`}
      and ${id === undefined ? sql`true` : sql`id = ${id}`}
    order by rank limit ${limit + 1}`);
  return {
    rows: found.slice(0, limit).map((row) => ({
      ...{ id: String(row.id), rank: row.rank, name: row.name, avatarUrl: row.avatar_url },
      ...{ tippers: row.tippers, tips: row.tips },
      value: row.value && (currency ? showAmount : dollars)(BigInt(row.value)),
      latest: row.latest && new Date(row.latest).toISOString(),
    })),
    hasMore: found.length > limit,
    unpriced: found[0]?.unpriced ?? 0,
  };
}

const namesOfRepos = (where: SQL) => sql`
  select ${repos.id}::text as key, ${repos.githubRepoId} as id, null as avatar_url,
    ${repos.owner} || '/' || ${repos.name} as name
  from ${repos} where ${where}`;
/** Someone who deleted their account keeps no line. */
const namesOfUsers = (key: SQL) => sql`
  select ${key} as key, ${users.githubId} as id, ${users.avatarUrl} as avatar_url,
    ${users.login} as name
  from ${users} where ${users.deletedAt} is null`;

const ALL_TIME = {
  sort: 'tippers',
  days: null,
  currency: null,
  owner: null,
  search: null,
} as const;

/** One repository's or person's line, over all time. Null when there is nothing to show. */
export async function readLine(
  db: Db,
  network: NetworkName,
  board: 'repositories' | 'received' | 'given',
  id: number,
): Promise<BoardRow | null> {
  const { rows } = await readBoard(db, network, { ...ALL_TIME, board }, { limit: 1, id });
  return rows[0] ?? null;
}

/** Changes whenever a counted tip lands, is claimed, gets its price or is returned. */
export async function boardStamp(db: Db, network: NetworkName): Promise<string> {
  const [row] = await db
    .select({
      stamp: sql<string>`concat_ws(':', count(*), count(*) filter (where ${tips.state} = 'paid'),
        count(${tips.usdCents}), max(${tips.createdAt}), sum(${tips.amount}))`,
    })
    .from(tips)
    .innerJoin(commands, eq(commands.id, tips.commandId))
    .innerJoin(repos, eq(repos.id, commands.repoId))
    .where(isCounted(network));
  return row!.stamp;
}
