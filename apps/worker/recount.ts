/**
 * Deletes the indexed contract events, reads them from Stellar again, and compares the totals.
 * Events older than the RPC's memory of about seven days are left alone, as they can't come back.
 *
 *   pnpm recount        in the demo: docker compose exec worker node apps/worker/recount.ts
 */
import { isDeepStrictEqual } from 'node:util';
import { openChain } from '@commend/core/chain';
import { loadConfig } from '@commend/core/config';
import { connect } from '@commend/core/db';
import { formatAmount } from '@commend/core/money';
import { chainEvents, commands, cursors, tips } from '@commend/core/schema';
import { Keypair } from '@stellar/stellar-sdk';
import { and, eq, gte, sql } from 'drizzle-orm';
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
}
await db.$client.end();
