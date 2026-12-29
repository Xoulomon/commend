import { repos } from '@commend/core/schema';
import { eq, sql } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { listAdminRepos } from '#lib/server/account.ts';
import { answer, oneOf, readBody, refuse, signInFirst } from '#lib/server/api.ts';

/** Which network a repository's `/tip` comments use, and the currency when none is typed. */
export const PATCH: RequestHandler = ({ params, request, locals }) =>
  answer('testnet', async ({ db, config }) => {
    if (!locals.user) return signInFirst();
    const body = await readBody(request);
    const network = oneOf(body.network, ['testnet', 'mainnet'], 'The network');
    const settings = config.networks[network];
    if (!settings) return refuse(409, 'NetworkOff', "Mainnet isn't available yet.");
    const codes = settings.currencies.map(({ code }) => code);
    const defaultCurrency = oneOf(body.currency, codes, 'The currency');
    const repo = (await listAdminRepos(locals.user))?.find(({ id }) => id === params.id);
    if (!repo) return refuse(404, 'NoSuchRepo', "You can't change that repository.");
    if (network === 'mainnet' && repo.network !== 'mainnet' && body.realMoney !== true) {
      return refuse(
        409,
        'ConfirmMainnet',
        `Tips in ${repo.owner}/${repo.name} will use real money from now on.`,
      );
    }
    // Judged by the row as it is now, so two at once can't miss a change.
    const networkChangedAt = sql`case when ${repos.network} = ${network} then ${repos.networkChangedAt} else now() end`;
    await db
      .update(repos)
      .set({ network, defaultCurrency, networkChangedAt })
      .where(eq(repos.id, repo.id));
    return { network, currency: defaultCurrency };
  });
