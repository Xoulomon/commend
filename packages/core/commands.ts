import { and, count, eq, gt, notInArray, sql } from 'drizzle-orm';
import type { Db, Tx } from './db.ts';
import type { GitHub, Person } from './github.ts';
import { commentTipId } from './ids.ts';
import { announce, enqueue } from './jobs.ts';
import { minimumTip, splitAmount } from './money.ts';
import type { Networks } from './networks.ts';
import { parseCommands, TEAM, type ParsedCommand } from './parser.ts';
import { commands, repos, tabs, tips, users } from './schema.ts';
import { transition } from './states.ts';
import { findTeam, verifyPerson, type Refusal } from './verifier.ts';

const COMMANDS_PER_HOUR = 20;
const TIPS_PER_PERSON_PER_THREAD_PER_DAY = 5;

/** A new comment on an issue or pull request. Edits must never reach this. */
export interface NewComment {
  id: number;
  body: string;
  threadNumber: number;
  /** By GitHub's clock. It may reach us much later. */
  writtenAt: Date;
  author: { id: number; login: string; isPerson: boolean };
}

/** Records the commands in a comment and queues them, or an answer to those that made no sense. A
 * repeated delivery records nothing new. Returns what was read. */
export async function receiveComment(
  db: Db,
  networks: Networks,
  repo: typeof repos.$inferSelect,
  comment: NewComment,
): Promise<ParsedCommand[]> {
  const network = networks[repo.network];
  if (!comment.author.isPerson || !network) return [];
  const parsed = parseCommands(
    comment.body,
    network.currencies.map(({ code }) => code),
  );
  if (parsed.length === 0) return [];
  const { networkChangedAt } = repo;
  const isOutdated = networkChangedAt !== null && !(comment.writtenAt > networkChangedAt);
  await db.transaction(async (tx) => {
    const { id: githubId, login } = comment.author;
    const [tipper] = await tx
      .insert(users)
      .values({ githubId, login })
      .onConflictDoUpdate({ target: users.githubId, set: { login } })
      .returning();
    for (const [commandIndex, command] of parsed.entries()) {
      const [added] = await tx
        .insert(commands)
        .values({
          network: network.name,
          source: 'comment',
          commentId: comment.id,
          commandIndex,
          repoId: repo.id,
          threadNumber: comment.threadNumber,
          tipperUserId: tipper!.id,
          ...(command.ok
            ? {
                target: command.target,
                currency: command.currency ?? repo.defaultCurrency,
                total: command.amount,
                note: command.note,
              }
            : { currency: repo.defaultCurrency, errorCode: command.error }),
          // Play money must never turn into real money on the way here.
          ...(isOutdated && { errorCode: 'NetworkChanged' }),
        })
        .onConflictDoNothing()
        .returning();
      if (!added) continue;
      if (added.errorCode) await announce(tx, added.id);
      else await enqueue(tx, 'verify_command', network.name, { commandId: added.id });
    }
  });
  return parsed;
}

type CommandError = Refusal | 'RateLimited' | 'BelowMinimum' | 'GitHubUnavailable';

/** Stops a command before anyone could be tipped. */
export async function rejectCommand(db: Db | Tx, commandId: string, errorCode: CommandError) {
  await db.transaction(async (tx) => {
    await tx.update(commands).set({ errorCode }).where(eq(commands.id, commandId));
    await announce(tx, commandId);
  });
}

/** Asks GitHub who the command is for and whether they contributed, then creates its tips. */
export async function verifyCommand(db: Db, github: GitHub, commandId: string): Promise<void> {
  const [row] = await db
    .select()
    .from(commands)
    .innerJoin(repos, eq(repos.id, commands.repoId))
    .innerJoin(users, eq(users.id, commands.tipperUserId))
    .where(eq(commands.id, commandId));
  if (!row) throw new Error(`There is no comment command ${commandId}`);
  const { commands: command, repos: repo, users: tipper } = row;
  const { threadNumber } = command;
  const now = new Date();

  // The nth command within an hour is judged by its place in line, so retries agree. Postgres
  // compares the times: ours lack its microseconds, and one comment's commands share theirs.
  const [recent] = await db
    .select({ count: count() })
    .from(commands)
    .where(
      and(
        eq(commands.tipperUserId, tipper.id),
        sql`${commands.createdAt} > (select c.created_at - interval '1 hour'
          from ${commands} c where c.id = ${commandId})`,
        sql`(${commands.createdAt}, ${commands.commentId}, ${commands.commandIndex}) <
          (select c.created_at, c.comment_id, c.command_index from ${commands} c where c.id = ${commandId})`,
      ),
    );
  if (recent!.count >= COMMANDS_PER_HOUR) return rejectCommand(db, commandId, 'RateLimited');

  type Receiver = { person: Person; reason?: string; error?: CommandError };
  let receivers: Receiver[];
  if (command.target === TEAM) {
    const thread = await github.getThread(repo, threadNumber);
    if (!thread) return rejectCommand(db, commandId, 'NotAPullRequest');
    const team = findTeam(thread, tipper.githubId, threadNumber, now);
    if (!team.ok) return rejectCommand(db, commandId, team.error);
    receivers = team.members;
  } else {
    const [person, thread] = await Promise.all([
      github.getPerson(repo, command.target!.slice(1)),
      github.getThread(repo, threadNumber),
    ]);
    if (!person || !thread) return rejectCommand(db, commandId, 'NoSuchAccount');
    const verdict = verifyPerson(person, tipper.githubId, thread, threadNumber, now);
    receivers = [
      { person, ...(verdict.ok ? { reason: verdict.reason } : { error: verdict.error }) },
    ];
  }

  const shares = splitAmount(command.total!, receivers.length);
  // The last share is the smallest.
  if (shares.at(-1)! < minimumTip(command.currency)) {
    return rejectCommand(db, commandId, 'BelowMinimum');
  }

  await db.transaction(async (tx) => {
    // Serialises two runs of the same command, after a lease ran out.
    await tx.select().from(commands).where(eq(commands.id, commandId)).for('update');
    if ((await tx.$count(tips, eq(tips.commandId, commandId))) > 0) return;

    // Two commands at once would each miss the other's tips.
    const line = `tips:${repo.id}:${threadNumber}:${tipper.id}`;
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${line}))`);
    const isOverLimit = await Promise.all(
      receivers.map(async ({ person }) => {
        const [earlier] = await tx
          .select({ count: count() })
          .from(tips)
          .innerJoin(commands, eq(commands.id, tips.commandId))
          .where(
            and(
              eq(commands.repoId, repo.id),
              eq(commands.threadNumber, threadNumber),
              eq(tips.tipperUserId, tipper.id),
              eq(tips.receiverGithubId, person.id),
              notInArray(tips.state, ['rejected', 'failed', 'cancelled']),
              gt(tips.createdAt, sql`now() - interval '1 day'`),
            ),
          );
        return earlier!.count >= TIPS_PER_PERSON_PER_THREAD_PER_DAY;
      }),
    );
    if (isOverLimit.includes(true)) return rejectCommand(tx, commandId, 'RateLimited');

    const [tab] = await tx
      .select()
      .from(tabs)
      .where(
        and(
          eq(tabs.network, command.network),
          eq(tabs.githubId, tipper.githubId),
          eq(tabs.currency, command.currency),
        ),
      )
      .limit(1);

    for (const [index, { person, reason, error }] of receivers.entries()) {
      // Their login, for receipts. They may never sign in.
      await tx
        .insert(users)
        .values({ githubId: person.id, login: person.login, githubCreatedAt: person.createdAt })
        .onConflictDoUpdate({
          target: users.githubId,
          set: { login: person.login, githubCreatedAt: person.createdAt },
        });
      const [tip] = await tx
        .insert(tips)
        .values({
          network: command.network,
          chainTipId: commentTipId(
            command.network,
            command.commentId!,
            command.commandIndex!,
            person.id,
          ),
          commandId,
          tipperUserId: tipper.id,
          receiverGithubId: person.id,
          amount: shares[index]!,
          reason,
          state: 'received',
        })
        .returning();
      await transition(tx, tip!.id, 'received', 'verifying');
      if (error) {
        await transition(tx, tip!.id, 'verifying', 'rejected', { errorCode: error });
      } else {
        // With a closed Tab the contract gives the answer. With none, the tip waits for one.
        await transition(tx, tip!.id, 'verifying', tab ? 'submitting' : 'awaiting_tab', {
          detail: reason,
        });
      }
    }
    if (tab && !receivers.some(({ error }) => error)) {
      await enqueue(tx, 'submit_tip', command.network, { commandId });
    }
  });
}
