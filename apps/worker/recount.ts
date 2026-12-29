/**
 * Deletes the indexed contract events, reads them from Stellar again, and compares the totals. Then
 * adds every board up from those events alone, and compares that with what the site shows.
 * Events older than the RPC's memory of about seven days are left alone, as they can't come back.
 *
 *   pnpm recount        in the demo: docker compose exec worker node apps/worker/recount.ts
 */
import { isDeepStrictEqual } from 'node:util';
import { readBoard, type Board } from '@commend/core/boards';
import { openChain } from '@commend/core/chain';
import { loadConfig } from '@commend/core/config';
import { connect } from '@commend/core/db';
import { formatAmount, parseAmount } from '@commend/core/money';
import type { Network } from '@commend/core/networks';
import { chainEvents, commands, cursors, repos, tips, users } from '@commend/core/schema';
import { isPublic } from '@commend/core/web-tips';
import { Keypair } from '@stellar/stellar-sdk';
import { aliasedTable, and, eq, gte, isNotNull, sql } from 'drizzle-orm';
import { indexEvents } from './indexer.ts';

const config = loadConfig(process.env);
const db = connect(config.databaseUrl);
const { testnet, mainnet } = config.networks;

for (const network of [testnet, mainnet]) {
  if (!network?.contractId) continue;
  const { name } = network;
  // Reading needs no real key.
  const chain = openChain(network, network.contractId, Keypair.random());

  const totals = async () => {
    const token = sql<string | null>`${chainEvents.data}->'fields'->>'token'`;
    const events = await db
      .select({
        type: chainEvents.type,
        token,
        count: sql<number>`count(*)::int`,
        sum: sql<string | null>`sum((${chainEvents.data}->'fields'->>'amount')::numeric)`,
      })
      .from(chainEvents)
      .where(eq(chainEvents.network, name))
      .groupBy(chainEvents.type, token)
      .orderBy(chainEvents.type, token);
    const states = await db
      .select({
        state: tips.state,
        currency: commands.currency,
        count: sql<number>`count(*)::int`,
        sum: sql<string>`sum(${tips.amount})`,
      })
      .from(tips)
      .innerJoin(commands, eq(commands.id, tips.commandId))
      .where(eq(tips.network, name))
      .groupBy(tips.state, commands.currency)
      .orderBy(tips.state, commands.currency);
    const row = (label: string, count: number, sum: string | null, code = '') =>
      `${label.padEnd(18)}${`${count}`.padStart(5)}  ${sum ? formatAmount(BigInt(sum)) : ''} ${code}`.trimEnd();
    return [
      ...events.map(({ type, token, count, sum }) => {
        const code = network.currencies.find((currency) => currency.token === token)?.code;
        return row(type, count, sum, sum ? code : '');
      }),
      ...states.map(({ state, currency, count, sum }) =>
        row(`tips ${state}`, count, sum, currency),
      ),
    ];
  };

  const before = await totals();
  console.log(`${name}, before:\n  ${before.join('\n  ')}`);
  const oldest = await chain.oldestLedger();
  const deleted = await db.transaction(async (tx) => {
    await tx.delete(cursors).where(eq(cursors.network, name));
    return tx
      .delete(chainEvents)
      .where(and(eq(chainEvents.network, name), gte(chainEvents.ledger, oldest + 20)))
      .returning({ id: chainEvents.eventId });
  });
  console.log(
    `Deleted ${deleted.length} events; ${await db.$count(chainEvents)} left. Indexing again`,
  );
  await indexEvents({ db, chain });
  const after = await totals();
  console.log(`${name}, after:\n  ${after.join('\n  ')}`);
  const isSame = isDeepStrictEqual(before, after);
  console.log(isSame ? 'The totals are the same.' : 'THE TOTALS DIFFER.');
  if (!isSame) process.exitCode = 1;
  if (!(await compareBoards(network))) process.exitCode = 1;
}
await db.$client.end();

/** Amounts, receivers and what became of each tip come from the contract's events. The contract knows
 * nothing of repositories or GitHub names, so those come from the database. */
async function compareBoards({ name, currencies }: Network): Promise<boolean> {
  const events = await db.select().from(chainEvents).where(eq(chainEvents.network, name));
  const sent = new Map<string, { receiver: number; token: string; amount: bigint }>();
  const returned = new Set<string>();
  for (const { type, data } of events) {
    const { topics, fields } = data as { topics: unknown[]; fields: Record<string, unknown> };
    const id = topics[0] as string;
    if (type === 'tip_refunded') returned.add(id);
    if (type !== 'tip_sent') continue;
    const { token, amount } = fields as { token: string; amount: string };
    sent.set(id, { receiver: Number(topics[2]), token, amount: BigInt(amount) });
  }
  const receivers = aliasedTable(users, 'receivers');
  const known = await db
    .select({
      id: tips.chainTipId,
      repo: sql<string>`${repos.owner} || '/' || ${repos.name}`,
      isShown: sql<boolean>`${isPublic}`,
      from: users.login,
      isFromGone: sql<boolean>`${users.deletedAt} is not null`,
      to: receivers.login,
    })
    .from(tips)
    .innerJoin(commands, eq(commands.id, tips.commandId))
    .innerJoin(repos, eq(repos.id, commands.repoId))
    .leftJoin(users, eq(users.id, tips.tipperUserId))
    .leftJoin(
      receivers,
      and(eq(receivers.githubId, tips.receiverGithubId), eq(tips.receiverDeleted, false)),
    )
    .where(and(eq(tips.network, name), isNotNull(tips.chainTipId)));
  const about = new Map(known.map((tip) => [tip.id!, tip]));

  const expected = new Map<string, { tips: number; amount: bigint }>();
  const add = (board: Board, who: string | null, code: string, amount: bigint) => {
    if (who === null) return;
    const key = `${board} ${who} ${code}`;
    const line = expected.get(key) ?? { tips: 0, amount: 0n };
    expected.set(key, { tips: line.tips + 1, amount: line.amount + amount });
  };
  let others = 0;
  for (const [id, { token, amount }] of sent) {
    const tip = about.get(id);
    if (!tip) others++;
    if (!tip?.isShown || returned.has(id)) continue;
    const code = currencies.find((each) => each.token === token)!.code;
    add('repositories', tip.repo, code, amount);
    add('received', tip.to, code, amount);
    add('given', tip.isFromGone ? null : tip.from, code, amount);
  }

  const shown = new Map<string, { tips: number; amount: bigint }>();
  for (const board of ['repositories', 'received', 'given'] as const) {
    for (const { code } of currencies) {
      const filter = {
        sort: 'tips',
        days: null,
        currency: code,
        owner: null,
        search: null,
      } as const;
      const { rows } = await readBoard(db, name, { ...filter, board }, { limit: 1_000_000 });
      for (const row of rows) {
        const amount = parseAmount(row.value!);
        if (!amount.ok) throw new Error(`The board shows ${row.value}`);
        shown.set(`${board} ${row.name} ${code}`, { tips: row.tips, amount: amount.units });
      }
    }
  }

  const keys = [...new Set([...expected.keys(), ...shown.keys()])].sort();
  const say = (line?: { tips: number; amount: bigint }) =>
    line ? `${line.tips} tips, ${formatAmount(line.amount)}` : 'nothing';
  let differences = 0;
  console.log(`${name}, boards added up from ${sent.size} tips in the contract's events:`);
  for (const key of keys) {
    const isEqual = isDeepStrictEqual(expected.get(key), shown.get(key));
    if (!isEqual) differences++;
    const verdict = isEqual ? 'same' : `DIFFERENT: the board shows ${say(shown.get(key))}`;
    console.log(`  ${key.padEnd(40)} ${say(expected.get(key)).padEnd(24)} ${verdict}`);
  }
  if (others > 0) console.log(`${others} tips were sent without Commend, and count nowhere.`);
  console.log(`${keys.length} totals compared, ${differences} differences.`);
  return differences === 0;
}
