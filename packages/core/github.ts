/** What Commend reads from GitHub. octokit.ts is the real one; packages/fixtures has a sample one. */
export interface Person {
  /** People are compared by this and never by login, because logins can change hands. */
  id: number;
  login: string;
  /** False for bots and organisations. */
  isPerson: boolean;
  createdAt: Date;
}

export interface Thread {
  isPullRequest: boolean;
  /** Null when the account was deleted. */
  author: Person | null;
  commenters: Person[];
  /** Authors and co-authors that GitHub links to an account. Empty for an issue. */
  committers: Person[];
  /** Submitted reviews, oldest first. Empty for an issue. */
  reviewers: Person[];
}

export type Reaction = 'eyes' | 'rocket' | 'confused';

export interface RepoRef {
  owner: string;
  name: string;
  installationId: number | null;
}

export interface GitHub {
  /** By GitHub's ID, so a new name doesn't matter. Null when the App can't see it. */
  getRepo(
    installationId: number,
    githubRepoId: number,
  ): Promise<{ owner: string; name: string; isPrivate: boolean } | null>;
  /** Null when there is no such account. */
  getPerson(repo: RepoRef, login: string): Promise<Person | null>;
  /** Null when there is no such thread, or the App can't see it. */
  getThread(repo: RepoRef, number: number): Promise<Thread | null>;
  /** Repeating a reaction changes nothing. */
  react(repo: RepoRef, commentId: number, reaction: Reaction): Promise<void>;
  /** Our own marked comment on a thread, or null. */
  findComment(repo: RepoRef, number: number, marker: string): Promise<number | null>;
  createComment(repo: RepoRef, number: number, body: string): Promise<number>;
  /** False when someone has deleted the comment. */
  updateComment(repo: RepoRef, commentId: number, body: string): Promise<boolean>;
}
