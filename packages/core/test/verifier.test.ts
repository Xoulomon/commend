import { describe, expect, test } from 'vitest';
import type { Person, Thread } from '../github.ts';
import { findTeam, verifyPerson } from '../verifier.ts';

const NOW = new Date('2026-12-28T12:00:00Z');
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000);
const person = (id: number, change: Partial<Person> = {}): Person => ({
  ...{ id, login: `person-${id}`, isPerson: true, createdAt: daysAgo(400) },
  ...change,
});
const TIPPER = 1;
const alice = person(2);

const pull = (change: Partial<Thread> = {}): Thread => ({
  ...{ isPullRequest: true, author: person(90), commenters: [], committers: [], reviewers: [] },
  ...change,
});
const issue = (change: Partial<Thread> = {}) => pull({ isPullRequest: false, ...change });
const verify = (who: Person, thread: Thread) => verifyPerson(who, TIPPER, thread, 42, NOW);

describe('who can be tipped', () => {
  test.each([
    ['pull request author', pull({ author: alice }), 'Opened #42'],
    ['commit author or co-author', pull({ committers: [alice] }), 'Wrote commits in #42'],
    ['reviewer', pull({ reviewers: [alice] }), 'Reviewed #42'],
    ['pull request commenter', pull({ commenters: [alice] }), 'Commented on #42'],
    ['issue author', issue({ author: alice }), 'Opened #42'],
    ['issue commenter', issue({ commenters: [alice] }), 'Commented on #42'],
    [
      'the strongest reason is kept',
      pull({ commenters: [alice], committers: [alice], reviewers: [alice] }),
      'Reviewed #42',
    ],
  ])('%s', (_name, thread, reason) => {
    expect(verify(alice, thread)).toEqual({ ok: true, reason });
  });

  test('someone who did nothing in the thread is refused', () => {
    expect(verify(alice, pull())).toEqual({ ok: false, error: 'NotAContributor' });
    expect(verify(alice, pull({ author: null }))).toEqual({ ok: false, error: 'NotAContributor' });
  });

  test('a bot or organisation is refused', () => {
    const bot = person(2, { isPerson: false });
    expect(verify(bot, pull({ author: bot }))).toEqual({ ok: false, error: 'NotAPerson' });
  });

  test('an account must be 30 days old', () => {
    const at = (createdAt: Date) => verify(person(2, { createdAt }), pull({ author: alice })).ok;
    expect(at(daysAgo(30))).toBe(true);
    expect(at(new Date(daysAgo(30).getTime() + 1))).toBe(false);
  });

  test('people are compared by ID, never by login', () => {
    const renamed = person(TIPPER, { login: 'new-name' });
    expect(verify(renamed, pull({ author: renamed }))).toEqual({ ok: false, error: 'OwnTip' });
    // Someone else took over the contributor's old login.
    const impostor = person(3, { login: alice.login });
    expect(verify(impostor, pull({ author: alice })).ok).toBe(false);
  });
});

describe('team', () => {
  const team = (thread: Thread) => {
    const found = findTeam(thread, TIPPER, 42, NOW);
    return found.ok ? found.members.map(({ person, reason }) => [person.id, reason]) : found.error;
  };

  test('the author, then reviewers by first review, once each', () => {
    const [b, c] = [person(3), person(4)];
    expect(
      team(pull({ author: alice, reviewers: [c, b, c, alice], commenters: [person(5)] })),
    ).toEqual([
      [2, 'Opened #42'],
      [4, 'Reviewed #42'],
      [3, 'Reviewed #42'],
    ]);
  });

  test('the tipper, bots and new accounts are left out', () => {
    const reviewers = [alice, person(3, { isPerson: false }), person(4, { createdAt: daysAgo(3) })];
    expect(team(pull({ author: person(TIPPER), reviewers }))).toEqual([[2, 'Reviewed #42']]);
  });

  test('issues, empty teams and more than 10 people are refused', () => {
    const many = (count: number) =>
      Array.from({ length: count }, (_, index) => person(100 + index));
    expect(team(issue({ author: alice }))).toBe('NotAPullRequest');
    expect(team(pull({ author: person(TIPPER) }))).toBe('NoTeam');
    expect(team(pull({ author: null, reviewers: many(10) }))).toHaveLength(10);
    expect(team(pull({ author: alice, reviewers: many(10) }))).toBe('TeamTooLarge');
  });
});
