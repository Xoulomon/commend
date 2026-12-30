/** Tips paid by QR code: someone pays our deposit account, and we pass it on to the contract. */
import { randomInt } from 'node:crypto';
import { Account, MuxedAccount } from '@stellar/stellar-sdk';
import { and, eq, sql } from 'drizzle-orm';
import { Refused, walletTipId, type Chain } from './chain.ts';
import type { Tx } from './db.ts';
import type { GitHub } from './github.ts';
import type { Arrival } from './horizon.ts';
import { oldDepositNonce } from './ids.ts';
import { enqueue } from './jobs.ts';
import { formatAmount } from './money.ts';
import type { Network } from './networks.ts';
import { commands, depositRequests, deposits, tips, users } from './schema.ts';
import { transition } from './states.ts';
import type { Context } from './sync.ts';
import { chooseReceiver, saveTip, type TipRequest } from './web-tips.ts';

const SHOWN_MINUTES = 60;

/** The SEP-7 link inside the QR code. Spaces have to be %20, so URLSearchParams won't do. */
export function paymentLink(
  network: Network,
  to: { address: string; memo: string; currency: string; amount: bigint },
): string {
  const { code, issuer } = network.currencies.find((each) => each.code === to.currency)!;
  const fields: [string, string][] = [
    ['destination', to.address],
    ['amount', formatAmount(to.amount)],
    ...(issuer
      ? ([
          ['asset_code', code],
          ['asset_issuer', issuer],
        ] as [string, string][])
      : []),
    ['memo', to.memo],
    ['memo_type', 'MEMO_ID'],
    // The specification asks for it only away from the public network.
    ...(network.name === 'mainnet'
      ? []
      : ([['network_passphrase', network.passphrase]] as [string, string][])),
  ];
  const query = fields.map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join('&');
  return `web+stellar:pay?${query}`;
}

/** Our account and the memo as one `M…` address. Wallets that can't read a payment link can scan
 * this, and then nobody can forget the memo. */
export const muxedAddress = (address: string, memo: string) =>
  new MuxedAccount(new Account(address, '0'), memo).accountId();

/** Twelve digits, and never a zero in front that a wallet could drop. */
const newMemo = () => `${randomInt(10 ** 11, 10 ** 12)}`;

/** Checks everything that could go wrong later, while no money has moved yet. */
export async function createQrTip(
  { db, chain }: Context,
  github: GitHub,
  tipper: typeof users.$inferSelect | null,
  request: TipRequest & { refundAddress: string | null },
): Promise<string> {
  const { depositAddress, network } = chain;
  if (!depositAddress) throw new Refused('QrOff');
  const { currency, ...receiver } = await chooseReceiver({ db, chain }, github, tipper, request);
  const { refundAddress, amount } = request;
  const [limits, ours, theirs] = await Promise.all([
    chain.getToken(currency.token),
    chain.getHoldings(depositAddress),
    refundAddress && chain.getHoldings(refundAddress),
  ]);
  if (!limits?.isEnabled) throw new Refused('TokenNotAllowed');
  if (amount < limits.minTip) throw new Refused('AmountInvalid');
  if (amount > limits.maxTip) throw new Refused('AboveMaxTip');
  if (ours?.get(currency.code)?.isFrozen !== false) throw new Refused('QrOff');
  if (refundAddress) {
    const canReceive = theirs && theirs.get(currency.code)?.isFrozen === false;
    if (!canReceive || refundAddress === depositAddress) throw new Refused('RefundUnusable');
  }
  return db.transaction(async (tx) => {
    const tip = await saveTip(tx, network.name, 'qr', tipper, { ...request, ...receiver });
    await transition(tx, tip.id, 'verifying', 'awaiting_deposit', { detail: receiver.reason });
    await tx.insert(depositRequests).values({
      ...{ network: network.name, tipId: tip.id, memo: newMemo(), expectedAmount: amount },
      refundAddress,
      shownUntil: sql`now() + make_interval(mins => ${SHOWN_MINUTES})`,
    });
    return tip.id;
  });
}

/** The ID of the tip that a payment becomes. One that went out under its old ID keeps it, so that
 * reading an old payment again, as after restoring a backup, can't send it twice. */
async function tipIdOf(chain: Chain, operationId: string): Promise<string> {
  const from = chain.depositAddress!;
  const old = walletTipId(from, oldDepositNonce(chain.network.name, operationId));
  if ((await chain.getTips([old])).has(old)) return old;
  return walletTipId(from, chain.depositNonce(operationId));
}

/** Records a payment, once, and starts the tip it is for. Any doubt leaves it unmatched. */
export async function receiveDeposit({ db, chain }: Context, arrival: Arrival): Promise<void> {
  const network = chain.network.name;
  const { token } = chain.network.currencies.find(({ code }) => code === arrival.currency)!;
  const limits = await chain.getToken(token);
  const isWithinLimits =
    limits !== null && arrival.amount >= limits.minTip && arrival.amount <= limits.maxTip;
  const chainTipId = await tipIdOf(chain, arrival.operationId);
  await db.transaction(async (tx) => {
    const [deposit] = await tx
      .insert(deposits)
      .values({ network, ...arrival })
      .onConflictDoNothing()
      .returning();
    if (!deposit || arrival.memo === null || !isWithinLimits) return;
    const [found] = await tx
      .select()
      .from(depositRequests)
      .innerJoin(tips, eq(tips.id, depositRequests.tipId))
      .innerJoin(commands, eq(commands.id, tips.commandId))
      .where(and(eq(depositRequests.network, network), eq(depositRequests.memo, arrival.memo)))
      .for('update');
    if (!found || found.commands.currency !== arrival.currency) return;

    const isFirst = ['awaiting_deposit', 'cancelled'].includes(found.tips.state);
    const tip = isFirst ? found.tips : await copyTip(tx, found);
    const { amount } = arrival;
    // What arrived counts, not what was asked for.
    await tx.update(tips).set({ amount, chainTipId, errorCode: null }).where(eq(tips.id, tip.id));
    await tx.update(commands).set({ total: amount }).where(eq(commands.id, tip.commandId));
    await tx.update(deposits).set({ matchedTipId: tip.id }).where(eq(deposits.id, deposit.id));
    await transition(tx, tip.id, tip.state, 'submitting', { detail: 'The payment arrived' });
    await enqueue(tx, 'submit_tip', network, { commandId: tip.commandId });
  });
}

/** Someone paid the same code again, which makes another tip just like the first. */
async function copyTip(
  tx: Tx,
  found: { tips: typeof tips.$inferSelect; commands: typeof commands.$inferSelect },
) {
  const { tips: tip, commands: command } = found;
  const { network, source, repoId, threadNumber, target, currency, total, note } = command;
  const [again] = await tx
    .insert(commands)
    .values({ network, source, repoId, threadNumber, target, currency, total, note })
    .returning();
  const { tipperUserId, hidden, receiverGithubId, amount, reason } = tip;
  const [copy] = await tx
    .insert(tips)
    .values({
      ...{ network, commandId: again!.id, tipperUserId, hidden, receiverGithubId, amount, reason },
      state: 'received',
    })
    .returning();
  await transition(tx, copy!.id, 'received', 'verifying');
  await transition(tx, copy!.id, 'verifying', 'awaiting_deposit', { detail: 'Paid again' });
  return { ...copy!, state: 'awaiting_deposit' as const };
}
