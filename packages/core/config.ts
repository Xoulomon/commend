import { readDemo } from './demo.ts';
import { loadNetworks, type Env, type Networks } from './networks.ts';

export interface Config {
  demo: boolean;
  /** Where people reach this server, without a slash at the end. */
  appUrl: string;
  databaseUrl: string;
  /** Null until the GitHub App is set up. Demo mode simulates GitHub instead. */
  github: { appId: string; privateKey: string; webhookSecret: string } | null;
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
  const { GITHUB_APP_ID: appId, GITHUB_PRIVATE_KEY: key, GITHUB_WEBHOOK_SECRET: secret } = env;
  const networks = loadNetworks(demo ? { ...env, ...readDemo(env)?.env } : env);
  return {
    demo,
    appUrl: env.APP_URL.replace(/\/+$/, ''),
    databaseUrl: env.DATABASE_URL,
    github:
      appId && key && secret
        ? // Hosts often store the key on one line.
          { appId, privateKey: key.replaceAll('\\n', '\n'), webhookSecret: secret }
        : null,
    networks,
  };
}
