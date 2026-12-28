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

export interface RepoRef {
  owner: string;
  name: string;
  installationId: number | null;
}

export interface GitHub {
  /** Null when there is no such account. */
  getPerson(repo: RepoRef, login: string): Promise<Person | null>;
  /** Null when there is no such thread, or the App can't see it. */
  getThread(repo: RepoRef, number: number): Promise<Thread | null>;
}
