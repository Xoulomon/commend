import type { GitHub, Person, Thread } from '@commend/core/github';

/** Made-up people. Their IDs are far above any that GitHub has given out, so none is a real person. */
const FIRST_ID = 9_000_000_000_001;
const person = (index: number, login: string): Person => ({
  id: FIRST_ID + index,
  login,
  isPerson: true,
  createdAt: new Date('2020-01-01T00:00:00Z'),
});

export const people = {
  mina: person(0, 'mina'),
  tunde: person(1, 'tunde'),
  ada: person(2, 'ada'),
  kofi: person(3, 'kofi'),
  sam: person(4, 'sam'),
};

export const sampleRepo = { githubRepoId: FIRST_ID, owner: 'mina', name: 'centre-court' };
export const samplePullRequest = 42;

const sampleThread: Thread = {
  isPullRequest: true,
  author: people.tunde,
  commenters: [people.mina, people.sam],
  committers: [people.tunde],
  reviewers: [people.ada, people.kofi],
};

/** Answers like GitHub, from memory. */
export function fakeGitHub(
  accounts: Person[] = Object.values(people),
  threads: Record<number, Thread> = { [samplePullRequest]: sampleThread },
): GitHub {
  return {
    getPerson: async (_repo, login) =>
      accounts.find((account) => account.login.toLowerCase() === login.toLowerCase()) ?? null,
    getThread: async (_repo, number) => threads[number] ?? null,
  };
}
