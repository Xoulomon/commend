import { readDemo } from './demo.ts';
import { loadNetworks, type Env, type Networks } from './networks.ts';

export interface Config {
  demo: boolean;
  databaseUrl: string;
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
  const networks = loadNetworks(demo ? { ...env, ...readDemo(env)?.env } : env);
  return { demo, databaseUrl: env.DATABASE_URL, networks };
}
