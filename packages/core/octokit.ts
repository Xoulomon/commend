import { App, RequestError, type Octokit } from 'octokit';
import type { GitHub, Person, Thread } from './github.ts';

/** An `Actor` or `User` in GitHub's GraphQL. Only a person has an ID and a date here. */
interface Actor {
  __typename: string;
  login: string;
  databaseId?: number;
  createdAt?: string;
}

const PERSON = `fragment person on Actor {
  __typename login ... on User { databaseId createdAt }
}`;

/** A deleted account is null. A bot carries no user ID, and nothing may be paid to one. */
const toPeople = (actors: (Actor | null)[]): Person[] =>
  actors.flatMap((actor) =>
    actor?.__typename === 'User'
      ? [
          {
            id: actor.databaseId!,
            login: actor.login,
            isPerson: true,
            createdAt: new Date(actor.createdAt!),
          },
        ]
      : [],
  );

export function octokitGitHub(clientFor: (installationId: number | null) => Promise<Octokit>) {
  const github: GitHub = {
    async getRepo(installationId, githubRepoId) {
      const octokit = await clientFor(installationId);
      try {
        const { data } = await octokit.request('GET /repositories/{id}', { id: githubRepoId });
        return { owner: data.owner.login, name: data.name, isPrivate: data.private };
      } catch (error) {
        return ifMissing(error);
      }
    },

    async getPerson(repo, login) {
      const octokit = await clientFor(repo.installationId);
      try {
        const { data } = await octokit.rest.users.getByUsername({ username: login });
        return {
          id: Number(data.id),
          login: data.login,
          isPerson: data.type === 'User',
          createdAt: new Date(data.created_at),
        };
      } catch (error) {
        return ifMissing(error);
      }
    },

    async getThread(repo, number) {
      const octokit = await clientFor(repo.installationId);
      const variables = { owner: repo.owner, name: repo.name, number };
      /** Reads every page of one connection on the thread. */
      const pages = async (on: string, connection: string, fields: string) => {
        const query = `query ($owner: String!, $name: String!, $number: Int!, $cursor: String) {
          repository(owner: $owner, name: $name) { thread: issueOrPullRequest(number: $number) {
            ... on ${on} { items: ${connection}(first: 100, after: $cursor) {
              nodes { ${fields} } pageInfo { hasNextPage endCursor }
            } }
          } }
        } ${PERSON}`;
        const result = await octokit.graphql.paginate(query, variables);
        return result.repository.thread.items.nodes;
      };

      const { repository } = await octokit
        .graphql<{
          repository: { thread: { __typename: string; author: Actor | null } | null } | null;
        }>(
          `query ($owner: String!, $name: String!, $number: Int!) {
          repository(owner: $owner, name: $name) { thread: issueOrPullRequest(number: $number) {
            __typename ... on Issue { author { ...person } } ... on PullRequest { author { ...person } }
          } }
        } ${PERSON}`,
          variables,
        )
        .catch(notFound);
      const thread = repository?.thread;
      if (!thread) return null;

      type Authored = { author: Actor | null };
      const isPullRequest = thread.__typename === 'PullRequest';
      const [comments, reviews, commits]: [
        Authored[],
        (Authored & { submittedAt: string | null })[],
        { commit: { authors: { nodes: { user: Actor | null }[] } } }[],
      ] = await Promise.all([
        pages(thread.__typename, 'comments', 'author { ...person }'),
        isPullRequest ? pages('PullRequest', 'reviews', 'submittedAt author { ...person }') : [],
        isPullRequest
          ? pages(
              'PullRequest',
              'commits',
              'commit { authors(first: 10) { nodes { user { ...person } } } }',
            )
          : [],
      ]);
      // A review that is still being written has no date.
      const submitted = reviews
        .filter((review) => review.submittedAt !== null)
        .sort((a, b) => Date.parse(a.submittedAt!) - Date.parse(b.submittedAt!));
      const result: Thread = {
        isPullRequest,
        author: toPeople([thread.author])[0] ?? null,
        commenters: toPeople(comments.map((comment) => comment.author)),
        committers: toPeople(
          commits.flatMap(({ commit }) => commit.authors.nodes.map((author) => author.user)),
        ),
        reviewers: toPeople(submitted.map((review) => review.author)),
      };
      return result;
    },

    async react({ owner, name, installationId }, commentId, content) {
      const octokit = await clientFor(installationId);
      const comment = { owner, repo: name, comment_id: commentId };
      // The command may have been deleted since. Its tip still stands.
      await octokit.rest.reactions.createForIssueComment({ ...comment, content }).catch(ifMissing);
    },

    async findComment({ owner, name, installationId }, number, marker) {
      const octokit = await clientFor(installationId);
      const comments = await octokit.paginate(octokit.rest.issues.listComments, {
        ...{ owner, repo: name, issue_number: number, per_page: 100 },
      });
      const own = comments.find(
        ({ user, body }) => user?.type === 'Bot' && body?.startsWith(marker),
      );
      return own ? Number(own.id) : null;
    },

    async createComment({ owner, name, installationId }, number, body) {
      const octokit = await clientFor(installationId);
      const { data } = await octokit.rest.issues.createComment({
        ...{ owner, repo: name, issue_number: number, body },
        // After a lost answer the comment may exist. The job looks for it before trying again.
        request: { retries: 0 },
      });
      return Number(data.id);
    },

    async updateComment({ owner, name, installationId }, commentId, body) {
      const octokit = await clientFor(installationId);
      const comment = { owner, repo: name, comment_id: commentId };
      const answer = await octokit.rest.issues.updateComment({ ...comment, body }).catch(ifMissing);
      return answer !== null;
    },
  };
  return github;
}

function ifMissing(error: unknown): null {
  if (error instanceof RequestError && error.status === 404) return null;
  throw error;
}

/** GraphQL reports a missing repository or thread as an error, with null data beside it. */
function notFound(error: unknown): { repository: null } {
  const errors = (error as { errors?: { type?: string }[] }).errors;
  if (errors?.length && errors.every(({ type }) => type === 'NOT_FOUND')) {
    return { repository: null };
  }
  throw error;
}

export function appGitHub({ appId, privateKey }: { appId: string; privateKey: string }): GitHub {
  const app = new App({ appId, privateKey });
  return octokitGitHub((installationId) => {
    if (installationId === null) throw new Error('This repository has no GitHub App installation');
    return app.getInstallationOctokit(installationId);
  });
}
