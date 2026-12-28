import { loadConfig } from '@commend/core/config';
import { connect } from '@commend/core/db';

function start() {
  const config = loadConfig(process.env);
  return { config, db: connect(config.databaseUrl) };
}

let started: ReturnType<typeof start> | undefined;

/** Created on first use, because the build imports this file without an environment. */
export const app = () => (started ??= start());
