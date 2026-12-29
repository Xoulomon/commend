/** What the bot writes on a thread: PRD section 10, "Bot wording". */
import { and, asc, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { withLock, type Db, type Tx } from './db.ts';
import type { GitHub } from './github.ts';
import { formatAmount, minimumTip } from './money.ts';
import type { Networks } from './networks.ts';
import { TEAM } from './parser.ts';
import { commands, jobs, repos, threadComments, tips, users } from './schema.ts';

type Command = typeof commands.$inferSelect;
type Tip = typeof tips.$inferSelect;

/** Invisible on GitHub. It finds our comment again if a crash lost its ID. */
export const MARKER = '<!-- commend -->';
/** Keeps a busy thread's comment well below GitHub's size limit. */
const MAX_LINES = 30;

/** One command with everything its line needs. */
export interface Line {
  command: Pick<Command, 'network' | 'target' | 'currency' | 'total' | 'note' | 'errorCode'>;
  /** Login of whoever wrote the command. */
  tipper: string;
  /** The largest share first. */
  tips: (Pick<Tip, 'id' | 'amount' | 'state' | 'errorCode' | 'errorLimit' | 'errorLeft'> & {
    receiver: string;
    expiresAt: Date | null;
  })[];
  /** Stellar failed at least once and the payment is being tried again. */
  isRetrying: boolean;
}

/** With cents, as money is written: 5, 2.50, 3.3333334. */
export function showAmount(units: bigint): string {
  const text = formatAmount(units);
  return /\.\d$/.test(text) ? `${text}0` : text;
}

const showDay = (date: Date) =>
  date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** Reads as a mention but notifies nobody. For people who didn't take part. */
const unlinked = (login: string) => `@&#8203;${login}`;

/** A note as plain text. Anyone can write one, so it may not notify people, link anywhere, or
 * change how the comment looks. */
export function cleanNote(note: string): string {
  return (
    note
      // Control characters, and those that reverse the direction of text.
      .replace(/[\p{Cc}\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/gu, ' ')
      .split(/\s+/)
      .filter((word) => !/@.|:\/\/|www\.|^\W*(mailto|xmpp):/i.test(word))
      .join(' ')
      .trim()
      .replace(/&/g, '&amp;')
      .replace(/[\\`*_[\](){}<>~|!]/g, '\\$&')
      // GitHub would link "#12" and "GH-12", and note the visit on the other thread.
      .replace(/#/g, '#&#8203;')
      .replace(/\$/g, '&#36;')
      .replace(/\bGH-(?=\d)/gi, '$&&#8203;')
  );
}

// In a code span, because @name is somebody's account.
const TRY = 'Try: `/tip @name 5 USDC for the review`';

/** Why nothing was sent. The caller names the tipper where a sentence doesn't. */
function explain(code: string, line: Line, settings: string, currencies: string[]): string {
  const { command, tipper, tips: legs } = line;
  const { currency } = command;
  const who = unlinked(legs[0]?.receiver ?? command.target?.slice(1) ?? '');
  const { errorLimit: limit = null, errorLeft: left = null } = legs[0] ?? {};
  const changeLimits = `[Change limits](${settings})`;
  switch (code) {
    case 'Unreadable':
      return `I couldn't read that. ${TRY}`;
    case 'NeedsAt':
      return `The name needs an @ in front. ${TRY}`;
    case 'NeedsAmount':
      return `That needs an amount. ${TRY}`;
    case 'BadAmount':
      return `The amount has to be a plain positive number, such as 5 or 0.25. ${TRY}`;
    case 'TooPrecise':
      return `An amount can have at most 7 decimals. ${TRY}`;
    case 'UnknownCurrency':
      return `I can send ${currencies.slice(0, -1).join(', ')} or ${currencies.at(-1)}. ${TRY}`;
    case 'OnePersonOnly':
      return 'One person per command. Write one line for each, or split a tip with `/tip team 10 USDC`.';
    case 'OnMergeUnsupported':
      return `Tipping on merge isn't supported yet. ${TRY}`;

    case 'NoSuchAccount':
      return `I couldn't find ${who} on GitHub, so the tip wasn't sent.`;
    case 'NotAPerson':
      return `${who} isn't a person's account, so the tip wasn't sent.`;
    case 'AccountTooNew':
      return `${who}'s GitHub account is less than 30 days old, so the tip wasn't sent.`;
    case 'OwnTip':
      return "You can't tip yourself.";
    case 'NotAContributor':
      return `${who} hasn't contributed to this thread, so the tip wasn't sent.`;
    case 'NotAPullRequest':
      return 'A team tip works only on a pull request.';
    case 'NoTeam':
      return 'Nobody else has worked on this pull request yet, so there is no team to tip.';
    case 'TeamTooLarge':
      return 'More than 10 people worked on this. Please tip them one at a time.';
    case 'RateLimited':
      return "That's too many for now. The limits are 20 commands an hour, and 5 tips a day to one person in a thread.";
    case 'BelowMinimum':
      return `The smallest tip is ${showAmount(minimumTip(currency))} ${currency} per person.`;
    case 'NetworkChanged':
      return 'This repository switched between testnet and mainnet after you wrote that, so nothing was sent. Please comment again.';
    case 'GitHubUnavailable':
      return "GitHub didn't respond, so the tip wasn't sent. Please try again.";

    case 'AbovePerTipCap':
      return limit === null
        ? `That's over your limit per tip. ${changeLimits}`
        : `That's over your limit of ${showAmount(limit)} ${currency} per tip. ${changeLimits}`;
    case 'AboveDailyCap':
      return limit === null || left === null
        ? `That would pass your daily limit. ${changeLimits}`
        : `That would pass your daily limit of ${showAmount(limit)} ${currency}. You have ${showAmount(left)} left today. ${changeLimits}`;
    case 'AboveBudget':
      return left === null
        ? `Your Tab doesn't have enough ${currency} left. ${changeLimits}`
        : `Your Tab has ${showAmount(left)} ${currency} left. ${changeLimits}`;
    case 'TabMissing':
    case 'TabExpired':
    case 'ApprovalMissing':
      return `Your ${currency} Tab is closed. [Open a Tab](${settings})`;
    case 'LowBalance':
      return `Your wallet doesn't hold enough ${currency} for this tip.`;
    case 'BalanceFrozen':
      return `The issuer of ${currency} has frozen your wallet's balance, so the tip wasn't sent.`;
    case 'AboveMaxTip':
      return "That's more than Commend allows in one tip. Please send a smaller one.";
    case 'EscrowFull':
      return `Too much ${currency} is waiting to be claimed already, so the tip wasn't sent.`;
    case 'Paused':
      return "New tips are paused, so this one wasn't sent.";
    case 'StellarUnavailable':
      return "Stellar didn't respond, so the tip wasn't sent. You weren't charged.";
    case 'WaitedTooLong':
      return `@${tipper}, no Tab was opened within 24 hours, so this tip wasn't sent.`;
    default:
      return "Something went wrong, so the tip wasn't sent. You weren't charged.";
  }
}

/** The line for one command, or null while there is nothing to say yet. */
export function writeLine(line: Line, appUrl: string, currencies: string[]): string | null {
  const { command, tipper, tips: legs } = line;
  const { currency, network } = command;
  const settings = `${appUrl}/${network}/settings/sending`;
  const receipt = (tip: { id: string }) => `${appUrl}/${network}/tip/${tip.id}`;
  const finish = (text: string) => {
    const named = text.startsWith(`@${tipper}`) ? text : `@${tipper}: ${text}`;
    return network === 'testnet' ? `${named} (testnet, no real value)` : named;
  };

  const errorCode = command.errorCode ?? legs.find((tip) => tip.errorCode)?.errorCode;
  if (errorCode) return finish(explain(errorCode, line, settings, currencies));
  if (legs.some(({ state }) => state === 'awaiting_tab')) {
    return finish(
      `@${tipper}, open a Tab to send this tip: [set limits](${settings}). We'll keep it for 24 hours.`,
    );
  }
  if (line.isRetrying) {
    return finish("Stellar isn't responding. We'll keep trying; you won't be charged twice.");
  }
  // The ledger settles all of a team at once.
  if (!legs.length || !legs.every(({ state }) => ['held', 'paid', 'refunded'].includes(state))) {
    return null;
  }

  const held = legs.filter(({ state }) => state === 'held');
  const refunded = legs.filter(({ state }) => state === 'refunded');
  const names = (some: typeof legs) => some.map(({ receiver }) => `@${receiver}`).join(', ');
  const note = cleanNote(command.note ?? '');
  const total = showAmount(command.total!);
  const isTeam = command.target === TEAM;
  const what = isTeam
    ? `split ${total} ${currency}: ${legs
        .map(({ receiver, amount }) => `@${receiver} ${showAmount(amount)}`)
        .join(', ')}`
    : `tipped @${legs[0]!.receiver} ${total} ${currency}`;
  const parts = [`@${tipper} ${what}${note && ` for "${note}"`}.`];
  if (held.length > 0) {
    const [first] = held;
    const until = first!.expiresAt ? ` before ${showDay(first!.expiresAt)}` : '';
    parts.push(`${names(held)}, it's waiting for you: [claim it](${receipt(first!)})${until}.`);
  }
  if (refunded.length > 0) {
    const whose = isTeam ? `${names(refunded)} didn't claim in time` : "It wasn't claimed in time";
    parts.push(`${whose}, so the money went back to @${tipper}.`);
  }
  if (isTeam) parts.push(`[Receipts](${receipt(legs[0]!)})`);
  else if (held.length === 0) {
    if (refunded.length === 0) parts.push('Paid.');
    parts.push(`[Receipt](${receipt(legs[0]!)})`);
  }
  return finish(parts.join(' '));
}

/** The bot's whole comment, always written afresh from the database. Null when it has nothing to
 * say. */
export async function writeThread(
  db: Db | Tx,
  networks: Networks,
  appUrl: string,
  repoId: string,
  threadNumber: number,
): Promise<string | null> {
  const rows = await db
    .select({ command: commands, tipper: users.login })
    .from(commands)
    .innerJoin(users, eq(users.id, commands.tipperUserId))
    .where(
      and(
        eq(commands.repoId, repoId),
        eq(commands.threadNumber, threadNumber),
        eq(commands.source, 'comment'),
      ),
    )
    .orderBy(desc(commands.commentId), desc(commands.commandIndex))
    .limit(MAX_LINES);
  if (rows.length === 0) return null;
  const ids = rows.map(({ command }) => command.id);
  const legs = await db
    // Whoever deleted their account here is `ghost`, as on GitHub.
    .select({ tip: tips, receiver: sql<string>`coalesce(${users.login}, 'ghost')` })
    .from(tips)
    .leftJoin(
      users,
      and(eq(users.githubId, tips.receiverGithubId), eq(tips.receiverDeleted, false)),
    )
    .where(inArray(tips.commandId, ids))
    .orderBy(desc(tips.amount), asc(tips.receiverGithubId));
  const failing = await db
    .select({ payload: jobs.payload })
    .from(jobs)
    .where(and(eq(jobs.kind, 'submit_tip'), isNotNull(jobs.lastError)));
  const retrying = new Set(failing.map(({ payload }) => payload.commandId));

  const lines = rows.reverse().flatMap(({ command, tipper }) => {
    const own = legs.filter(({ tip }) => tip.commandId === command.id);
    const line: Line = {
      ...{ command, tipper, isRetrying: retrying.has(command.id) },
      tips: own.map(({ tip, receiver }) => ({ ...tip, receiver })),
    };
    const currencies = networks[command.network]?.currencies.map(({ code }) => code) ?? [];
    return writeLine(line, appUrl, currencies) ?? [];
  });
  return lines.length > 0 ? `${MARKER}\n${lines.join('\n\n')}` : null;
}

/** Brings the bot's one comment on a command's thread up to date, and reacts to the command. */
export async function updateThreadComment(
  db: Db,
  github: GitHub,
  networks: Networks,
  appUrl: string,
  commandId: string,
): Promise<void> {
  const [row] = await db
    .select()
    .from(commands)
    .innerJoin(repos, eq(repos.id, commands.repoId))
    .where(eq(commands.id, commandId));
  const { commands: command, repos: repo } = row!;
  // Tips from the website have nothing to say on GitHub.
  if (command.source !== 'comment') return;
  const { threadNumber } = command;

  // One at a time per thread, or two tips at once would each post a first comment.
  await withLock(db, `thread:${repo.id}:${threadNumber}`, async () => {
    const body = await writeThread(db, networks, appUrl, repo.id, threadNumber);
    if (!body) return;
    const [known] = await db
      .select()
      .from(threadComments)
      .where(
        and(eq(threadComments.repoId, repo.id), eq(threadComments.threadNumber, threadNumber)),
      );
    let githubCommentId =
      known?.githubCommentId ?? (await github.findComment(repo, threadNumber, MARKER));
    if (githubCommentId === null || !(await github.updateComment(repo, githubCommentId, body))) {
      githubCommentId = await github.createComment(repo, threadNumber, body);
    }
    await db
      .insert(threadComments)
      .values({ repoId: repo.id, threadNumber, githubCommentId })
      .onConflictDoUpdate({
        target: [threadComments.repoId, threadComments.threadNumber],
        set: { githubCommentId },
      });
  });

  const states = await db.select().from(tips).where(eq(tips.commandId, commandId));
  if (command.errorCode || states.some(({ errorCode }) => errorCode)) {
    await github.react(repo, command.commentId!, 'confused');
  } else if (states.some(({ state }) => ['held', 'paid', 'refunded'].includes(state))) {
    await github.react(repo, command.commentId!, 'rocket');
  }
}
