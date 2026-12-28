import type { Person, Thread } from './github.ts';

const MINIMUM_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_TEAM = 10;

export type Refusal =
  | 'NoSuchAccount'
  | 'NotAPerson'
  | 'AccountTooNew'
  | 'OwnTip'
  | 'NotAContributor'
  | 'NotAPullRequest'
  | 'NoTeam'
  | 'TeamTooLarge';

/** Why someone may be tipped, as the receipt shows it, for example "Reviewed #42". */
export type Verdict = { ok: true; reason: string } | { ok: false; error: Refusal };

const isOldEnough = (person: Person, now: Date) =>
  now.getTime() - person.createdAt.getTime() >= MINIMUM_AGE_MS;

export function verifyPerson(
  person: Person,
  tipperId: number,
  thread: Thread,
  number: number,
  now: Date,
): Verdict {
  if (!person.isPerson) return { ok: false, error: 'NotAPerson' };
  if (person.id === tipperId) return { ok: false, error: 'OwnTip' };
  if (!isOldEnough(person, now)) return { ok: false, error: 'AccountTooNew' };
  const among = (people: (Person | null)[]) => people.some((other) => other?.id === person.id);
  if (among([thread.author])) return { ok: true, reason: `Opened #${number}` };
  if (among(thread.reviewers)) return { ok: true, reason: `Reviewed #${number}` };
  if (among(thread.committers)) return { ok: true, reason: `Wrote commits in #${number}` };
  if (among(thread.commenters)) return { ok: true, reason: `Commented on #${number}` };
  return { ok: false, error: 'NotAContributor' };
}

export type Team =
  { ok: true; members: { person: Person; reason: string }[] } | { ok: false; error: Refusal };

/** The author, then reviewers by first review, without the tipper, bots and new accounts. */
export function findTeam(thread: Thread, tipperId: number, number: number, now: Date): Team {
  if (!thread.isPullRequest) return { ok: false, error: 'NotAPullRequest' };
  const members = new Map<number, { person: Person; reason: string }>();
  for (const person of [thread.author, ...thread.reviewers]) {
    if (!person || members.has(person.id)) continue;
    const verdict = verifyPerson(person, tipperId, thread, number, now);
    if (verdict.ok) members.set(person.id, { person, reason: verdict.reason });
  }
  if (members.size === 0) return { ok: false, error: 'NoTeam' };
  if (members.size > MAX_TEAM) return { ok: false, error: 'TeamTooLarge' };
  return { ok: true, members: [...members.values()] };
}
