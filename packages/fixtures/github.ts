import type { GitHub, Person, Reaction, Thread } from '@commend/core/github';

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

export const sampleRepo = {
  ...{ githubRepoId: FIRST_ID, installationId: FIRST_ID },
  ...{ owner: 'mina', name: 'centre-court' },
};
export const samplePullRequest = 42;

const sampleThread: Thread = {
  isPullRequest: true,
  author: people.tunde,
  commenters: [people.mina, people.sam],
  committers: [people.tunde],
  reviewers: [people.ada, people.kofi],
};

export interface FakeGitHub extends GitHub {
  /** The bot's comments by ID, as they read now. */
  comments: Map<number, { thread: number; body: string }>;
  reactions: { commentId: number; reaction: Reaction }[];
}

/** Answers like GitHub, from memory. */
export function fakeGitHub(
  accounts: Person[] = Object.values(people),
  threads: Record<number, Thread> = { [samplePullRequest]: sampleThread },
): FakeGitHub {
  const comments: FakeGitHub['comments'] = new Map();
  const reactions: FakeGitHub['reactions'] = [];
  return {
    comments,
    reactions,
    getRepo: async (_installationId, githubRepoId) =>
      githubRepoId === sampleRepo.githubRepoId
        ? { owner: sampleRepo.owner, name: sampleRepo.name, isPrivate: false }
        : null,
    getPerson: async (_repo, login) =>
      accounts.find((account) => account.login.toLowerCase() === login.toLowerCase()) ?? null,
    getThread: async (_repo, number) => threads[number] ?? null,
    react: async (_repo, commentId, reaction) => {
      const isRepeat = reactions.some(
        (given) => given.commentId === commentId && given.reaction === reaction,
      );
      if (!isRepeat) reactions.push({ commentId, reaction });
    },
    findComment: async (_repo, number, marker) =>
      [...comments].find(
        ([, { thread, body }]) => thread === number && body.startsWith(marker),
      )?.[0] ?? null,
    createComment: async (_repo, thread, body) => {
      const id = FIRST_ID + comments.size;
      comments.set(id, { thread, body });
      return id;
    },
    updateComment: async (_repo, id, body) => {
      const comment = comments.get(id);
      if (comment) comment.body = body;
      return comment !== undefined;
    },
  };
}
