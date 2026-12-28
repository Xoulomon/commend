import { env } from 'node:process';
import { app } from '#lib/server/app.ts';

export function load({ locals }) {
  const { config } = app();
  const { user } = locals;
  return {
    user: user && { login: user.login, avatarUrl: user.avatarUrl },
    isDemo: config.demo,
    isMainnetOn: config.networks.mainnet !== null,
    wallets: {
      sample: config.demo && user ? user.login : null,
      walletConnectId: env.PUBLIC_WALLETCONNECT_PROJECT_ID || null,
    },
  };
}
