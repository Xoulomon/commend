import type { Chain } from '@commend/core/chain';
import { rejectCommand, verifyCommand } from '@commend/core/commands';
import type { Db } from '@commend/core/db';
import type { GitHub } from '@commend/core/github';
import {
  claimJob,
  enqueue,
  finishJob,
  MAX_ATTEMPTS,
  repeatJob,
  retryJob,
  withLease,
  type Job,
  type JobKind,
} from '@commend/core/jobs';
import type { NetworkName } from '@commend/core/networks';
import { indexEvents, reconcile } from './indexer.ts';
import { giveUpOnTips, resumeSubmissions, submitTips } from './submitter.ts';
import type { Context } from './sync.ts';
import { expireWaiting, extendStorage, priceTip, refundExpired } from './upkeep.ts';

export interface WorkerOptions {
  db: Db;
  /** One for each network that is switched on. */
  chains: Chain[];
  github: GitHub;
  signal: AbortSignal;
}

const IDLE_MS = 500;
const MINUTE = 60;

/** Recurring jobs and how long each rests between runs, in seconds. */
const RECURRING = {
  resume_submissions: 30,
  index_events: 5,
  expire_waiting: 5,
  reconcile: 10 * MINUTE,
  refund_expired: 10 * MINUTE,
  extend_storage: 7 * 24 * 60 * MINUTE,
} satisfies Partial<Record<JobKind, number>>;
const restOf = (kind: JobKind): number | undefined => RECURRING[kind as keyof typeof RECURRING];

/** These send transactions, so each network runs them one at a time and nothing else waits. */
const SENDING: JobKind[] = ['submit_tip', 'resume_submissions', 'refund_expired', 'extend_storage'];
const OTHER: JobKind[] = [
  ...(['verify_command', 'index_events', 'reconcile', 'price_tip', 'expire_waiting'] as const),
];

/** Runs jobs until the signal fires, then finishes the ones in progress. */
export async function runWorker({ db, chains, github, signal }: WorkerOptions): Promise<void> {
  const networks = chains.map((chain) => chain.network.name);
  if (networks.length === 0) return;
  for (const network of networks) {
    for (const kind of Object.keys(RECURRING) as (keyof typeof RECURRING)[]) {
      await enqueue(db, kind, network, {});
    }
  }

  function run(job: Job): Promise<void> {
    const { network } = job.payload;
    const context: Context = { db, chain: chains.find((chain) => chain.network.name === network)! };
    switch (job.kind) {
      case 'verify_command':
        return verifyCommand(db, github, job.payload.commandId!);
      case 'submit_tip':
        return submitTips(context, job.payload.commandId!);
      case 'price_tip':
        return priceTip(context, job.payload.tipId!);
      case 'resume_submissions':
        return resumeSubmissions(context);
      case 'index_events':
        return indexEvents(context);
      case 'reconcile':
        return reconcile(context);
      case 'expire_waiting':
        return expireWaiting(db, network);
      case 'refund_expired':
        return refundExpired(context);
      case 'extend_storage':
        return extendStorage(context);
    }
  }

  /** What to tell people once a job has failed for the last time. */
  async function giveUp(job: Job): Promise<void> {
    const chain = chains.find((open) => open.network.name === job.payload.network)!;
    if (job.kind === 'submit_tip') await giveUpOnTips({ db, chain }, job.payload.commandId!);
    if (job.kind === 'verify_command') {
      await rejectCommand(db, job.payload.commandId!, 'GitHubUnavailable');
    }
  }

  async function handle(job: Job): Promise<void> {
    const rest = restOf(job.kind);
    try {
      await withLease(db, job, () => run(job));
      await (rest ? repeatJob(db, job, rest) : finishJob(db, job));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`${job.kind} on ${job.payload.network}, attempt ${job.attempts}: ${message}`);
      if (rest) return repeatJob(db, job, Math.min(rest, MINUTE), message);
      if (job.attempts < MAX_ATTEMPTS) return retryJob(db, job, message);
      await giveUp(job);
      await finishJob(db, job);
    }
  }

  async function loop(kinds: JobKind[], on: NetworkName[]): Promise<void> {
    while (!signal.aborted) {
      try {
        const job = await claimJob(db, kinds, on);
        if (job) {
          await handle(job);
          continue;
        }
      } catch (error) {
        // Postgres is away. Leases hand the job to whoever comes back first.
        console.error('Job queue:', error instanceof Error ? error.message : error);
      }
      await pause(IDLE_MS, signal);
    }
  }

  await Promise.all([
    ...networks.map((network) => loop(SENDING, [network])),
    loop(OTHER, networks),
    loop(OTHER, networks),
  ]);
}

/** Waits, or returns at once when the signal fires. */
export function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done);
  });
}
