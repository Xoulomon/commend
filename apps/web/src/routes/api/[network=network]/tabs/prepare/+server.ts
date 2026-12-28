import { Refused, type Limits } from '@commend/core/chain';
import { parseAmount } from '@commend/core/money';
import { savePrepared } from '@commend/core/wallet-transactions';
import type { RequestHandler } from './$types';
import { answer, oneOf, readBody, refuse, signInFirst, text, wallet } from '#lib/server/api.ts';

const DAY = 86_400;

/** An unsigned transaction to open, change or close the Tab of one currency. */
export const POST: RequestHandler = ({ params, request, locals }) =>
  answer(params.network, async (open) => {
    const { user } = locals;
    if (!user) return signInFirst();
    const { chain, db } = open;
    const body = await readBody(request);
    const action = oneOf(body.action, ['open', 'change', 'close'], 'The action');
    const owner = wallet(body.wallet);
    const currency = chain.network.currencies.find(({ code }) => code === body.currency);
    if (!currency) throw new Refused('TokenNotAllowed');
    const { token } = currency;

    if (action === 'close') {
      const prepared = await chain.prepareForWallet(owner, chain.closeTab(owner, token));
      return pick(await savePrepared(db, open, 'close_tab', owner, user.githubId, prepared));
    }

    const read = (value: unknown, name: string) => {
      const amount = parseAmount(text(value, name));
      return amount.ok ? amount.units : null;
    };
    const budget = read(body.budget, 'The budget');
    const perTipCap = body.perTip === null ? null : read(body.perTip, 'The per-tip cap');
    const dailyCap = body.perDay === null ? null : read(body.perDay, 'The daily cap');
    if (
      budget === null ||
      (perTipCap === null && body.perTip !== null) ||
      (dailyCap === null && body.perDay !== null)
    ) {
      return refuse(400, 'BadAmount', 'Each limit has to be a positive number, such as 5 or 0.25.');
    }
    const days = Number(oneOf(`${body.days as number}`, ['7', '30', '90'], 'The number of days'));
    const pace = await chain.getPace();
    const limits: Limits = {
      ...{ budget, perTipCap, dailyCap },
      liveUntilLedger: pace.ledger + Math.round((days * DAY) / pace.secondsPerLedger),
    };
    if (action === 'change') {
      // A Tab belongs to a wallet and a GitHub account. Changing someone else's from here would
      // only confuse both.
      const tab = await chain.getTab(owner, token);
      if (tab?.githubId !== user.githubId) throw new Refused('TabMissing');
      const operation = chain.setLimits(owner, token, limits);
      const prepared = await chain.prepareForWallet(owner, operation);
      return pick(await savePrepared(db, open, 'set_limits', owner, user.githubId, prepared));
    }
    const operation = chain.openTab(owner, user.githubId, token, limits);
    const prepared = await chain.prepareForWallet(owner, operation);
    return pick(await savePrepared(db, open, 'open_tab', owner, user.githubId, prepared));
  });

const pick = ({ envelope, txHash }: { envelope: string; txHash: string }) => ({ envelope, txHash });
