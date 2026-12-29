/** The practice thread: a made-up pull request whose tips are real testnet payments. A typed comment
 * goes through the same signed webhook as one from GitHub. */
import { createHmac, randomUUID } from 'node:crypto';
import { showAmount, writeThread } from '@commend/core/replies';
import { commands, jobs, repos, tips, users } from '@commend/core/schema';
import { people, samplePullRequest, sampleRepo } from '@commend/fixtures/github';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { fromMarkdown } from 'mdast-util-from-markdown';
import type { PhrasingContent } from 'mdast';
import { app } from './app.ts';

/** What people typed, by comment ID. The database keeps only what a command meant, and after a
 * restart that is enough to show it again. */
const typed = new Map<number, string>();
const LINES = 30;

export type Piece = { text: string; href?: string; isCode?: boolean };
export interface PracticeComment {
  id: number;
  author: string;
  body: string;
  reactions: string[];
}

/** The payload GitHub would send for a new comment, signed with this server's own secret. */
export function signedComment(login: string, body: string) {
  const { webhookSecret } = app().config;
  if (!webhookSecret) throw new Error('GITHUB_WEBHOOK_SECRET is not set');
  const author = Object.values(people).find((person) => person.login === login) ?? people.mina;
  // Above every sample ID and every real one, and rising, like GitHub's.
  const id = 8_000_000_000_000_000 + Date.now();
  const { githubRepoId, owner, name, installationId } = sampleRepo;
  const payload = JSON.stringify({
    action: 'created',
    issue: { number: samplePullRequest },
    comment: {
      ...{ id, body, created_at: new Date().toISOString() },
      user: { id: author.id, login: author.login, type: 'User' },
    },
    repository: {
      ...{ id: githubRepoId, name, full_name: `${owner}/${name}`, private: false },
      owner: { login: owner },
    },
    installation: { id: installationId },
  });
  typed.set(id, body);
  return {
    body: payload,
    headers: {
      ...{ 'content-type': 'application/json', 'x-github-event': 'issue_comment' },
      'x-github-delivery': randomUUID(),
      'x-hub-signature-256': `sha256=${createHmac('sha256', webhookSecret).update(payload).digest('hex')}`,
    },
  };
}

export async function readPractice() {
  const { config, db } = app();
  const [repo] = await db
    .select()
    .from(repos)
    .where(eq(repos.githubRepoId, sampleRepo.githubRepoId));
  if (!repo) return { comments: [], reply: [], isWorking: false };
  const rows = await db
    .select({
      command: commands,
      author: users.login,
      states: sql<string[] | null>`array_agg(${tips.state}::text)`,
      errors: sql<number>`count(${tips.errorCode})::int`,
    })
    .from(commands)
    .innerJoin(users, eq(users.id, commands.tipperUserId))
    .leftJoin(tips, eq(tips.commandId, commands.id))
    .where(
      and(
        ...[eq(commands.repoId, repo.id), eq(commands.source, 'comment')],
        eq(commands.threadNumber, samplePullRequest),
      ),
    )
    .groupBy(commands.id, users.login)
    .orderBy(desc(commands.commentId), asc(commands.commandIndex))
    .limit(LINES);

  const comments = new Map<number, PracticeComment>();
  let isWorking = (await db.$count(jobs, eq(jobs.kind, 'process_webhook'))) > 0;
  for (const { command, author, states, errors } of rows) {
    const id = command.commentId!;
    const amount = command.total === null ? '' : ` ${showAmount(command.total)}`;
    const note = command.note ? ` for ${command.note}` : '';
    const meaning = command.target
      ? `/tip ${command.target}${amount} ${command.currency}${note}`
      : '/tip (a line Commend could not read)';
    const known = comments.get(id);
    const comment = known ?? { id, author, body: typed.get(id) ?? '', reactions: [] };
    if (!typed.has(id)) comment.body = [meaning, comment.body].filter(Boolean).join('\n');
    comments.set(id, comment);
    // The same rule as the bot's, in packages/core/replies.ts.
    const settled = (states ?? []).filter(Boolean);
    const isDone = settled.some((state) => ['held', 'paid', 'refunded'].includes(state));
    const isRefused = command.errorCode !== null || errors > 0;
    const add = (reaction: string) => {
      if (!comment.reactions.includes(reaction)) comment.reactions.push(reaction);
    };
    if (!command.errorCode || command.target) add('👀');
    if (isRefused) add('😕');
    else if (isDone) add('🚀');
    if (!isRefused && !isDone && !settled.includes('awaiting_tab')) isWorking = true;
  }
  const reply = await writeThread(db, config.networks, '', repo.id, samplePullRequest);
  return {
    comments: [...comments.values()].reverse(),
    reply: reply ? toPieces(reply) : [],
    isWorking,
  };
}

/** The bot's Markdown, which uses only text, links and code. */
function toPieces(markdown: string): Piece[][] {
  const piece = (node: PhrasingContent): Piece[] => {
    if (node.type === 'text') return [{ text: node.value }];
    if (node.type === 'inlineCode') return [{ text: node.value, isCode: true }];
    if (node.type === 'link') {
      return [
        {
          text: node.children
            .flatMap(piece)
            .map(({ text }) => text)
            .join(''),
          href: node.url,
        },
      ];
    }
    return [];
  };
  return fromMarkdown(markdown).children.flatMap((block) =>
    block.type === 'paragraph' ? [block.children.flatMap(piece)] : [],
  );
}
