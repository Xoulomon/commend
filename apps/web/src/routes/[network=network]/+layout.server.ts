import { error } from '@sveltejs/kit';
import { app } from '#lib/server/app.ts';

export function load({ params }) {
  const { config } = app();
  const settings = config.networks[params.network];
  if (!settings) error(404, "Mainnet isn't set up on this server.");
  return {
    network: params.network,
    // Browser code gets it from here, so that only networks.ts holds one.
    target: { name: params.network, passphrase: settings.passphrase },
    currencies: settings.currencies.map(({ code }) => code),
  };
}
