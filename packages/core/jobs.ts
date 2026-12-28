import { and, eq, sql } from 'drizzle-orm';
import { messageOf, type Db, type Tx } from './db.ts';
import type { NetworkName } from './networks.ts';
import { jobs } from './schema.ts';

/** What each kind of job carries besides its network. */
export interface JobPayloads {
  process_webhook: { deliveryId: string };
  /** `cause` names the change to show, so a change during a redraw queues another one. */
  update_thread_comment: { commandId: string; cause: string };
  verify_command: { commandId: string };
  submit_tip: { commandId: string };
  /** Pays everything that is waiting for one person. */
  claim_tips: { githubId: string };
  price_tip: { tipId: string };
  resume_submissions: object;
  watch_deposits: object;
  index_events: object;
  reconcile: object;
  expire_waiting: object;
  refund_expired: object;
  extend_storage: object;
}
export type JobKind = keyof JobPayloads;
export type Job = typeof jobs.$inferSelect & { kind: JobKind };

export const MAX_ATTEMPTS = 5;
/** Longer than a healthy job's slowest step. A running job renews it, a killed one can't. */
const LEASE_SECONDS = 30;
/** 5, 20, 80, then 320 seconds: about seven minutes in all. */
const backoffSeconds = (attempts: number) => 5 * 4 ** (attempts - 1);

const inSeconds = (seconds: number) => sql`now() + make_interval(secs => ${seconds})`;

/** Adds a job once: a second one with the same key is ignored while the first still exists. */
export async function enqueue<K extends JobKind>(
  db: Db | Tx,
  kind: K,
  network: NetworkName | null,
  payload: JobPayloads[K],
): Promise<void> {
  const key = [kind, network ?? 'any', ...Object.values(payload)].join(':');
  await db
    .insert(jobs)
    .values({ kind, key, payload: { network, ...payload } })
    .onConflictDoNothing();
}

/** Redraws the bot's comment to show what this transaction changes. */
export async function announce(tx: Tx, commandId: string): Promise<void> {
  const [row] = await tx.execute<{ id: string }>(sql`select pg_current_xact_id()::text as id`);
  await enqueue(tx, 'update_thread_comment', null, { commandId, cause: row!.id });
}

/** Takes the next job that is due. Others skip it until its lease runs out. */
export async function claimJob(
  db: Db,
  kinds: JobKind[],
  networks: NetworkName[],
): Promise<Job | undefined> {
  const list = (values: string[]) =>
    sql`(${sql.join(
      values.map((value) => sql`${value}`),
      sql`, `,
    )})`;
  const [job] = await db
    .update(jobs)
    .set({ attempts: sql`${jobs.attempts} + 1`, lockedUntil: inSeconds(LEASE_SECONDS) })
    .where(
      eq(
        jobs.id,
        sql`(select id from ${jobs}
          where run_at <= now() and (locked_until is null or locked_until < now())
            and kind in ${list(kinds)}
            and (payload->>'network' is null or payload->>'network' in ${list(networks)})
          order by run_at, id limit 1 for update skip locked)`,
      ),
    )
    .returning();
  return job as Job | undefined;
}

/** Only the holder of the current lease may change a job, in case a slow one was taken over. */
const held = (job: Job) => and(eq(jobs.id, job.id), eq(jobs.attempts, job.attempts));

export async function finishJob(db: Db, job: Job): Promise<void> {
  await db.delete(jobs).where(held(job));
}

/** Puts a job back. A recurring job starts counting afresh. */
export async function repeatJob(db: Db, job: Job, seconds: number, error?: string): Promise<void> {
  await db
    .update(jobs)
    .set({ runAt: inSeconds(seconds), lockedUntil: null, attempts: 0, lastError: error ?? null })
    .where(held(job));
}

export async function retryJob(db: Db, job: Job, error: string): Promise<void> {
  await db
    .update(jobs)
    .set({ runAt: inSeconds(backoffSeconds(job.attempts)), lockedUntil: null, lastError: error })
    .where(held(job));
}

/** Keeps a job's lease alive while `work` runs. */
export async function withLease<T>(db: Db, job: Job, work: () => Promise<T>): Promise<T> {
  const renew = setInterval(
    () => {
      db.update(jobs)
        .set({ lockedUntil: inSeconds(LEASE_SECONDS) })
        .where(held(job))
        // The next renewal tries again, and every job is safe to run twice.
        .catch((error) => console.error(`Lease of ${job.kind}:`, messageOf(error)));
    },
    (LEASE_SECONDS * 1000) / 3,
  );
  try {
    return await work();
  } finally {
    clearInterval(renew);
  }
}
