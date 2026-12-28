import { readDemo } from '@commend/core/demo';
import { app } from '#lib/server/app.ts';

export function load() {
  // Only the progress. The rest of that file is secret keys.
  return { setup: app().config.demo ? (readDemo(process.env)?.setup ?? null) : null };
}
