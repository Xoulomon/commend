import { logError } from '#lib/server/api.ts';
import { listAdminRepos } from '#lib/server/account.ts';
import { app } from '#lib/server/app.ts';

export async function load({ locals }) {
  const { config } = app();
  const networks = Object.fromEntries(
    [config.networks.testnet, config.networks.mainnet].flatMap((each) =>
      each ? [[each.name, each.currencies.map(({ code }) => code)]] : [],
    ),
  ) as Record<string, string[]>;
  const install = config.github?.slug
    ? `https://github.com/apps/${config.github.slug}/installations/new`
    : null;
  if (!locals.user) return { networks, install, repos: [], problem: null };
  try {
    const found = await listAdminRepos(locals.user);
    return {
      ...{ networks, install },
      repos: (found ?? []).map(({ id, owner, name, network, defaultCurrency, isPrivate }) => ({
        ...{ id, owner, name, network, currency: defaultCurrency, isPrivate },
      })),
      problem: found ? null : ('sign-in' as const),
    };
  } catch (error) {
    logError('Repositories', error);
    return { networks, install, repos: [], problem: 'github' as const };
  }
}
