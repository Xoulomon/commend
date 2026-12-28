import { openChains, type Chain } from '@commend/core/chain';
import { loadConfig } from '@commend/core/config';
import { connect } from '@commend/core/db';
import { readDemo } from '@commend/core/demo';
import type { GitHub } from '@commend/core/github';
import type { NetworkName } from '@commend/core/networks';
import { appGitHub } from '@commend/core/octokit';
import { fakeGitHub } from '@commend/fixtures/github';
import { error } from '@sveltejs/kit';

function configure() {
  const config = loadConfig(process.env);
  const secrets = config.demo ? readDemo(process.env)?.env : process.env;
  let github: GitHub | null = null;
  if (config.demo) github = fakeGitHub();
  else if (config.github) github = appGitHub(config.github);
  return { config, github, chains: openChains(config.networks, secrets ?? {}) };
}

function start() {
  const { config, ...rest } = configure();
  return { config, ...rest, db: connect(config.databaseUrl) };
}

let started: ReturnType<typeof start> | undefined;

/** Created on first use, because the build imports this file without an environment. */
export function app() {
  started ??= start();
  // The demo's contract appears while the site is already running.
  if (started.config.demo && started.chains.length === 0) Object.assign(started, configure());
  return started;
}

export type Open = ReturnType<typeof app> & { chain: Chain };

/** One network, ready to use. Otherwise the visitor is told why not. */
export function open(network: NetworkName): Open {
  const running = app();
  const chain = running.chains.find((each) => each.network.name === network);
  if (chain) return { ...running, chain };
  if (network === 'mainnet') error(404, "Mainnet isn't set up on this server.");
  const setup = running.config.demo ? readDemo(process.env)?.setup : null;
  error(
    503,
    setup
      ? `The demo is still setting itself up on the Stellar testnet. Now: ${setup.step}.`
      : 'Testnet needs a contract ID and an operator secret on this server.',
  );
}
