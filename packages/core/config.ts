import { readDemo } from './demo.ts';
import { parseAmount } from './money.ts';
import { loadNetworks, type Env, type Networks } from './networks.ts';

export interface Config {
  demo: boolean;
  /** Where people reach this server, without a slash at the end. */
  appUrl: string;
  databaseUrl: string;
  /** Null until the GitHub App is set up. Demo mode simulates GitHub instead. */
  github: {
    appId: string;
    privateKey: string;
    slug: string;
    clientId: string;
    clientSecret: string;
  } | null;
  webhookSecret: string | null;
  /** Keys session tokens. Without it nobody can sign in. */
  sessionSecret: string | null;
  /** 32 bytes that encrypt stored GitHub tokens. */
  tokenKey: Buffer | null;
  sponsorDailyLimit: bigint;
  networks: Networks;
}

export function loadConfig(env: Env): Config {
  const demo = env.DEMO === '1';
  if (demo) {
    // Demo mode invents accounts and simulates GitHub, so it must never be near real money.
    const mainnet = Object.keys(env).filter((name) => name.startsWith('MAINNET_') && env[name]);
    if (mainnet.length > 0) throw new Error(`DEMO=1 can't run with ${mainnet.join(', ')} set`);
  }
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
  if (!env.APP_URL) throw new Error('APP_URL is not set');
  const all = demo ? { ...env, ...readDemo(env)?.env } : env;
  const { GITHUB_APP_ID: appId, GITHUB_PRIVATE_KEY: key } = all;
  const tokenKey = all.TOKEN_ENCRYPTION_KEY
    ? Buffer.from(all.TOKEN_ENCRYPTION_KEY, 'base64')
    : null;
  if (tokenKey && tokenKey.length !== 32) throw new Error('TOKEN_ENCRYPTION_KEY is not 32 bytes');
  const limit = parseAmount(all.SPONSOR_DAILY_LIMIT_XLM || '15');
  if (!limit.ok) throw new Error('SPONSOR_DAILY_LIMIT_XLM is not an amount');
  return {
    demo,
    appUrl: env.APP_URL.replace(/\/+$/, ''),
    databaseUrl: env.DATABASE_URL,
    github:
      appId && key
        ? {
            appId,
            // Hosts often store the key on one line.
            privateKey: key.replaceAll('\\n', '\n'),
            slug: all.GITHUB_APP_SLUG ?? '',
            clientId: all.GITHUB_CLIENT_ID ?? '',
            clientSecret: all.GITHUB_CLIENT_SECRET ?? '',
          }
        : null,
    webhookSecret: all.GITHUB_WEBHOOK_SECRET || null,
    sessionSecret: all.SESSION_SECRET || null,
    tokenKey,
    sponsorDailyLimit: limit.units,
    networks: loadNetworks(all),
  };
}
