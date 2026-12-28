/** What reached an account, from Horizon. The RPC can't answer this: it keeps a week, by contract. */
import type { Horizon } from '@stellar/stellar-sdk';
import { parseAmount } from './money.ts';
import type { Network } from './networks.ts';

export interface Arrival {
  operationId: string;
  /** A memo of type ID or text, since many wallets send what people type as text, or the ID inside an
   * `M…` address. Null when there is none, and when two of them disagree. */
  memo: string | null;
  /** One we list. Anything else is ignored. */
  currency: string;
  amount: bigint;
}

type Asset = Pick<Horizon.HorizonApi.BalanceChange, 'asset_type' | 'asset_code' | 'asset_issuer'>;
type Move = Asset & { amount: string; to_muxed_id?: string; destination_muxed_id?: string };
/** Every kind of operation that Horizon counts as a payment. */
type Operation = (
  | Horizon.HorizonApi.PaymentOperationResponse
  | Horizon.HorizonApi.PathPaymentOperationResponse
  | Horizon.HorizonApi.PathPaymentStrictSendOperationResponse
  | Horizon.HorizonApi.AccountMergeOperationResponse
  | Horizon.HorizonApi.InvokeHostFunctionOperationResponse
  | Horizon.HorizonApi.CreateAccountOperationResponse
) & { transaction?: { memo_type: string; memo?: string } };
type Page<T> = { _embedded: { records: T[] } };

export const PAGE = 200;

async function get<T>(network: Network, path: string): Promise<T[]> {
  const answer = await fetch(new URL(path, `${network.horizonUrl.replace(/\/+$/, '')}/`), {
    signal: AbortSignal.timeout(20_000),
  });
  if (!answer.ok) throw new Error(`Horizon answered ${answer.status}`);
  return ((await answer.json()) as Page<T>)._embedded.records;
}

function currencyOf(network: Network, { asset_type, asset_code, asset_issuer }: Asset) {
  const [code, issuer] = asset_type === 'native' ? ['XLM', null] : [asset_code, asset_issuer];
  return network.currencies.find((listed) => listed.code === code && listed.issuer === issuer)
    ?.code;
}

function unitsOf(amount: string): bigint {
  if (/^0(\.0+)?$/.test(amount)) return 0n;
  const parsed = parseAmount(amount);
  if (!parsed.ok) throw new Error(`Horizon gave an amount that can't be read: ${amount}`);
  return parsed.units;
}

/** What one operation brought to `account`, by currency, and the IDs in the addresses it used. */
async function creditsOf(network: Network, account: string, operation: Operation) {
  let moved: Move[] = [];
  switch (operation.type as string) {
    case 'payment':
    case 'path_payment_strict_receive':
    case 'path_payment_strict_send': {
      const payment = operation as Horizon.HorizonApi.PaymentOperationResponse;
      // One that the account sent, even to itself, brings nothing.
      if (payment.to === account && payment.from !== account) moved = [payment];
      break;
    }
    case 'invoke_host_function': {
      const { asset_balance_changes: changes } =
        operation as Horizon.HorizonApi.InvokeHostFunctionOperationResponse;
      moved = (changes ?? []).filter(({ to, from }) => to === account && from !== account);
      break;
    }
    case 'account_merge': {
      if ((operation as Horizon.HorizonApi.AccountMergeOperationResponse).into !== account) break;
      // The operation doesn't say how much there was.
      const effects = await get<{ type: string; account: string; amount: string }>(
        network,
        `operations/${operation.id}/effects?limit=${PAGE}`,
      );
      moved = effects
        .filter((effect) => effect.type === 'account_credited' && effect.account === account)
        .map(({ amount }) => ({ asset_type: 'native', amount }));
    }
    // `create_account` is how this account itself was made.
  }
  const credits = new Map<string, bigint>();
  const ids = new Set<string>();
  for (const each of moved) {
    const currency = currencyOf(network, each);
    const units = unitsOf(each.amount);
    if (!currency || units === 0n) continue;
    credits.set(currency, (credits.get(currency) ?? 0n) + units);
    const id = each.to_muxed_id ?? each.destination_muxed_id;
    if (id) ids.add(id);
  }
  return { credits, ids };
}

/** The next page of the account's payments, oldest first. */
export async function readPayments(network: Network, account: string, cursor: string | null) {
  const query = new URLSearchParams({ order: 'asc', limit: `${PAGE}`, join: 'transactions' });
  if (cursor) query.set('cursor', cursor);
  const records = await get<Operation>(network, `accounts/${account}/payments?${query}`);
  const arrivals: Arrival[] = [];
  for (const operation of records) {
    if (!operation.transaction_successful) continue;
    const { memo_type: type, memo } = operation.transaction ?? {};
    const { credits, ids } = await creditsOf(network, account, operation);
    if (memo && (type === 'id' || type === 'text')) ids.add(memo);
    const [only = null] = ids.size === 1 ? ids : [];
    for (const [currency, amount] of credits) {
      arrivals.push({ operationId: operation.id, memo: only, currency, amount });
    }
  }
  return {
    arrivals,
    cursor: records.at(-1)?.paging_token ?? cursor,
    more: records.length === PAGE,
  };
}
