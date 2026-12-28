import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Env } from './networks.ts';

/** What the worker's demo setup has made so far, shared with the website through a volume. */
export interface Demo {
  /** The variables a real deployment would set by hand. */
  env: Record<string, string>;
  /** Secret keys of the sample accounts. They hold only testnet money. */
  accounts: Record<string, string>;
  setup: { step: string; error: string | null; ready: boolean };
}

const folder = (env: Env) => env.DEMO_DIR || '.demo';

export function readDemo(env: Env): Demo | null {
  try {
    return JSON.parse(readFileSync(join(folder(env), 'demo.json'), 'utf8')) as Demo;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

/** Written beside and then renamed, so that a reader never sees half a file. */
export function writeDemo(env: Env, demo: Demo): void {
  mkdirSync(folder(env), { recursive: true });
  const file = join(folder(env), 'demo.json');
  writeFileSync(`${file}.new`, JSON.stringify(demo, null, 2), { mode: 0o600 });
  renameSync(`${file}.new`, file);
}
