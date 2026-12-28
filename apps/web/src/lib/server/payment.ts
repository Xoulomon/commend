/** What a guest needs to pay a tip by QR code, and what has happened to the payment. */
import { muxedAddress, paymentLink } from '@commend/core/deposits';
import { formatAmount } from '@commend/core/money';
import { showAmount } from '@commend/core/replies';
import { commands, depositRequests, deposits, tips } from '@commend/core/schema';
import { and, asc, eq, isNull, sql, type SQL } from 'drizzle-orm';
import encodeQR from 'qr';
import type { Db } from '@commend/core/db';
import type { Open } from './app.ts';

export interface PaymentView {
  /** The SEP-7 link, which is also what the code holds. */
  link: string;
  address: string;
  memo: string;
  /** Both in one, for wallets that only read addresses. */
  muxed: string;
  /** Exactly as it goes into a wallet. */
  amount: string;
  currency: string;
  issuer: string | null;
  shownUntil: string;
  hasRefund: boolean;
  /** Payments with this memo that couldn't become a tip. The reference is ours, not the ledger's,
   * because that one would lead to whoever paid. */
  strays: { reference: string; amount: string; currency: string }[];
}

const withMemoOf = (tipId: SQL | string) =>
  sql`${deposits.matchedTipId} is null and exists (select 1 from ${depositRequests}
    where ${depositRequests.tipId} = ${tipId} and ${depositRequests.network} = ${deposits.network}
      and ${depositRequests.memo} = ${deposits.memo})`;

/** Changes whenever a page that shows this tip has something new to say. */
export async function stampOf(db: Db, where: SQL | undefined): Promise<string | null> {
  const strays = sql<number>`(select count(*)::int from ${deposits}
    where ${withMemoOf(sql`${tips}.id`)})`;
  const [tip] = await db
    .select({ state: tips.state, problem: tips.errorCode, strays })
    .from(tips)
    .where(where);
  return tip ? `${tip.state}:${tip.problem ?? ''}:${tip.strays}` : null;
}

/** Null once the tip is on its way. From then on nobody needs the memo, and with it anyone could
 * look up who paid. */
export async function readPayment(
  { db, chain }: Open,
  tip: typeof tips.$inferSelect,
): Promise<PaymentView | null> {
  if (!['awaiting_deposit', 'cancelled'].includes(tip.state) || !chain.depositAddress) return null;
  const [row] = await db
    .select({ request: depositRequests, currency: commands.currency })
    .from(depositRequests)
    .innerJoin(commands, eq(commands.id, tip.commandId))
    .where(eq(depositRequests.tipId, tip.id));
  if (!row) return null;
  const { request, currency } = row;
  const { memo, expectedAmount: amount } = request;
  const strays = await db
    .select()
    .from(deposits)
    .where(
      and(
        eq(deposits.network, tip.network),
        eq(deposits.memo, memo),
        isNull(deposits.matchedTipId),
      ),
    )
    .orderBy(asc(deposits.createdAt));
  const address = chain.depositAddress;
  return {
    link: paymentLink(chain.network, { address, memo, currency, amount }),
    ...{ address, memo, currency, amount: formatAmount(amount) },
    muxed: muxedAddress(address, memo),
    issuer: chain.network.currencies.find(({ code }) => code === currency)?.issuer ?? null,
    shownUntil: request.shownUntil.toISOString(),
    hasRefund: request.refundAddress !== null,
    strays: strays.map((each) => ({
      reference: each.id.slice(0, 8).toUpperCase(),
      ...{ amount: showAmount(each.amount), currency: each.currency },
    })),
  };
}

/** The code as one SVG path, with the four empty modules around it that scanners need. A screen
 * doesn't get torn or dirty, so the weakest correction gives the largest, easiest squares. */
export function drawQr(text: string): { size: number; path: string } {
  const rows = encodeQR(text, 'raw', { ecc: 'low', border: 4 });
  const path = rows
    .flatMap((row, y) => row.map((isDark, x) => (isDark ? `M${x} ${y}h1v1h-1z` : '')))
    .join('');
  return { size: rows.length, path };
}
