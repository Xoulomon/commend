import { Refused } from '@commend/core/chain';
import { commands, tips } from '@commend/core/schema';
import {
  checkPaidFees,
  prepareSponsorship,
  savePrepared,
  type WalletKind,
} from '@commend/core/wallet-transactions';
import { and, eq } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { answer, oneOf, readBody, signInFirst, text, wallet } from '#lib/server/api.ts';
import type { Open } from '#lib/server/app.ts';

const ACTIONS = ['link', 'change', 'request', 'cancel', 'finish', 'trustline'] as const;

/** The next thing to sign on the way to a linked wallet. `step` says what it is. */
export const POST: RequestHandler = ({ params, request, locals }) =>
  answer(params.network, async (open) => {
    if (!locals.user) return signInFirst();
    const { githubId } = locals.user;
    const { chain, db, config } = open;
    const body = await readBody(request);
    const action = oneOf(body.action, ACTIONS, 'The action');
    const signer = wallet(body.wallet);
    await checkPaidFees(open, githubId);

    const save = async (kind: WalletKind, prepared: Parameters<typeof savePrepared>[5]) => {
      const saved = await savePrepared(db, open, kind, signer, githubId, prepared);
      return { step: kind, envelope: saved.envelope, txHash: saved.txHash };
    };

    if (action === 'link') {
      const currencies = await waitingCurrencies(open, githubId);
      const holdings = await chain.getHoldings(signer);
      if (!holdings || currencies.some(({ code }) => !holdings.get(code))) {
        const { sponsorDailyLimit: limit } = config;
        try {
          const saved = await prepareSponsorship(open, githubId, signer, currencies, limit);
          return { step: 'sponsor', envelope: saved.envelope, txHash: saved.txHash };
        } catch (error) {
          // An account that exists can be linked now, and take the other currencies later.
          if (!holdings || !(error instanceof Refused)) throw error;
        }
      }
      return save(
        'link_wallet',
        await chain.prepareForWallet(signer, chain.linkWallet(githubId, signer)),
      );
    }
    if (action === 'trustline') {
      const currency = chain.network.currencies.find(({ code }) => code === body.currency);
      if (!currency?.issuer) throw new Refused('TokenNotAllowed');
      return save('trustline', await chain.prepareTrustline(signer, currency));
    }
    if (action === 'change') {
      const newWallet = wallet(body.newWallet);
      if (!(await chain.getHoldings(newWallet))) throw new Refused('AccountMissing');
      const operation = chain.changeWallet(githubId, newWallet);
      if (!body.proof) {
        return { step: 'proof', ...(await chain.askNewWallet(signer, operation, newWallet)) };
      }
      const { auth, until, signature } = body.proof as Record<string, unknown>;
      const proof = {
        auth: (Array.isArray(auth) ? auth : []).map((each) => text(each, 'The proof', 10_000)),
        until: Number(until),
        signature: text(signature, 'The signature'),
      };
      const signed = await chain.withNewWallet(operation, newWallet, proof);
      return save('change_wallet', await chain.prepareForWallet(signer, signed));
    }
    const [kind, operation] = (
      {
        request: ['request_relink', chain.requestRelink(githubId, signer)],
        cancel: ['cancel_relink', chain.cancelRelink(githubId)],
        finish: ['finish_relink', chain.finishRelink(githubId)],
      } as const
    )[action];
    return save(kind, await chain.prepareForWallet(signer, operation));
  });

/** Currencies of held tips that need a trustline. */
async function waitingCurrencies({ db, chain }: Open, githubId: number) {
  const rows = await db
    .selectDistinct({ currency: commands.currency })
    .from(tips)
    .innerJoin(commands, eq(commands.id, tips.commandId))
    .where(
      and(
        eq(tips.network, chain.network.name),
        eq(tips.receiverGithubId, githubId),
        eq(tips.state, 'held'),
      ),
    );
  const codes = rows.map(({ currency }) => currency);
  return chain.network.currencies.filter(({ code, issuer }) => issuer && codes.includes(code));
}
